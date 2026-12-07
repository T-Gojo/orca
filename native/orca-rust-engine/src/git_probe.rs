use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LinkedWorktreeEntry {
    path: String,
    head_oid: Option<String>,
    branch: Option<String>,
    locked: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitProbeOutput {
    git_dir: String,
    common_dir: String,
    head_branch: Option<String>,
    head_oid: Option<String>,
    has_gitmodules: bool,
    has_textconv: bool,
    submodule_recurse: bool,
    worktrees: Vec<LinkedWorktreeEntry>,
}

fn resolve_git_dirs(worktree_path: &Path) -> Option<(PathBuf, PathBuf)> {
    let dot_git = worktree_path.join(".git");
    let meta = fs::symlink_metadata(&dot_git).ok()?;
    let git_dir = if meta.is_dir() {
        dot_git
    } else {
        let raw = fs::read_to_string(&dot_git).ok()?;
        let rest = raw.trim().strip_prefix("gitdir:")?.trim();
        let p = PathBuf::from(rest);
        if p.is_absolute() {
            p
        } else {
            worktree_path.join(p)
        }
    };
    let git_dir = fs::canonicalize(&git_dir).unwrap_or(git_dir);
    let commondir_file = git_dir.join("commondir");
    let common_dir = if let Ok(rel) = fs::read_to_string(&commondir_file) {
        let trimmed = rel.trim();
        let candidate = if Path::new(trimmed).is_absolute() {
            PathBuf::from(trimmed)
        } else {
            git_dir.join(trimmed)
        };
        fs::canonicalize(&candidate).unwrap_or(candidate)
    } else {
        git_dir.clone()
    };
    Some((git_dir, common_dir))
}

fn load_packed_refs(common_dir: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(content) = fs::read_to_string(common_dir.join("packed-refs")) else {
        return map;
    };
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('^') {
            continue;
        }
        if let Some((oid, ref_name)) = trimmed.split_once(' ') {
            if oid.len() >= 40 && oid.bytes().all(|b| b.is_ascii_hexdigit()) {
                map.insert(ref_name.trim().to_string(), oid.to_string());
            }
        }
    }
    map
}

fn resolve_ref_oid(
    common_dir: &Path,
    ref_name: &str,
    packed: &HashMap<String, String>,
) -> Option<String> {
    let loose_path = common_dir.join(ref_name);
    if let Ok(raw) = fs::read_to_string(loose_path) {
        let trimmed = raw.trim();
        if let Some(target) = trimmed.strip_prefix("ref:") {
            return resolve_ref_oid(common_dir, target.trim(), packed);
        }
        if trimmed.len() >= 40 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Some(trimmed.to_string());
        }
    }
    packed.get(ref_name).cloned()
}

fn parse_head_file(
    head_path: &Path,
    common_dir: &Path,
    packed: &HashMap<String, String>,
) -> (Option<String>, Option<String>) {
    let Ok(raw) = fs::read_to_string(head_path) else {
        return (None, None);
    };
    let trimmed = raw.trim();
    if let Some(sym) = trimmed.strip_prefix("ref:") {
        let sym = sym.trim();
        let branch = sym.strip_prefix("refs/heads/").map(str::to_string);
        let oid = resolve_ref_oid(common_dir, sym, packed);
        return (branch, oid);
    }
    if trimmed.len() >= 40 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return (None, Some(trimmed.to_string()));
    }
    (None, None)
}

fn scan_config_flags(config_text: &str) -> (bool, Option<bool>) {
    let mut in_diff_section = false;
    let mut in_submodule_section = false;
    let mut has_textconv = false;
    let mut submodule_recurse = None;
    for raw_line in config_text.lines() {
        let line = raw_line.split(['#', ';']).next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            let header = line[1..line.len() - 1].trim().to_ascii_lowercase();
            in_diff_section = header == "diff" || header.starts_with("diff ");
            in_submodule_section = header == "submodule";
            continue;
        }
        if in_diff_section {
            if let Some((key, val)) = line.split_once('=') {
                if key.trim().eq_ignore_ascii_case("textconv") && !val.trim().is_empty() {
                    has_textconv = true;
                }
            }
        } else if in_submodule_section {
            if let Some((key, val)) = line.split_once('=') {
                if key.trim().eq_ignore_ascii_case("recurse") {
                    let v = val.trim().to_ascii_lowercase();
                    submodule_recurse = Some(matches!(v.as_str(), "true" | "yes" | "on" | "1"));
                }
            } else if line.eq_ignore_ascii_case("recurse") {
                submodule_recurse = Some(true);
            }
        }
    }
    (has_textconv, submodule_recurse)
}

fn list_linked_worktrees(
    common_dir: &Path,
    packed: &HashMap<String, String>,
) -> Vec<LinkedWorktreeEntry> {
    let mut out = Vec::new();
    if let Some(primary_root) = common_dir.parent() {
        if common_dir.file_name().and_then(|s| s.to_str()) == Some(".git") {
            let (branch, head_oid) = parse_head_file(&common_dir.join("HEAD"), common_dir, packed);
            out.push(LinkedWorktreeEntry {
                path: primary_root.to_string_lossy().into_owned(),
                head_oid,
                branch,
                locked: false,
            });
        }
    }
    let wt_root = common_dir.join("worktrees");
    let Ok(entries) = fs::read_dir(&wt_root) else {
        return out;
    };
    for entry in entries.flatten() {
        let wt_admin = entry.path();
        let Ok(gitdir_raw) = fs::read_to_string(wt_admin.join("gitdir")) else {
            continue;
        };
        let gitdir_path = PathBuf::from(gitdir_raw.trim());
        let resolved_gitdir = if gitdir_path.is_absolute() {
            gitdir_path
        } else {
            wt_admin.join(gitdir_path)
        };
        let Some(wt_checkout) = resolved_gitdir.parent() else {
            continue;
        };
        let (branch, head_oid) = parse_head_file(&wt_admin.join("HEAD"), common_dir, packed);
        let locked = wt_admin.join("locked").exists();
        out.push(LinkedWorktreeEntry {
            path: wt_checkout.to_string_lossy().into_owned(),
            head_oid,
            branch,
            locked,
        });
    }
    out
}

pub fn run_git_probe(worktree_path: &Path) -> i32 {
    let Some((git_dir, common_dir)) = resolve_git_dirs(worktree_path) else {
        return 2;
    };
    let packed = load_packed_refs(&common_dir);
    let (head_branch, head_oid) = parse_head_file(&git_dir.join("HEAD"), &common_dir, &packed);
    let has_gitmodules = worktree_path.join(".gitmodules").is_file();

    let mut has_textconv = false;
    let mut submodule_recurse = false;
    for cfg_path in [common_dir.join("config"), git_dir.join("config.worktree")] {
        if let Ok(cfg) = fs::read_to_string(cfg_path) {
            let (tc, sub) = scan_config_flags(&cfg);
            has_textconv |= tc;
            if let Some(rec) = sub {
                submodule_recurse = rec;
            }
        }
    }
    let worktrees = list_linked_worktrees(&common_dir, &packed);
    let output = GitProbeOutput {
        git_dir: git_dir.to_string_lossy().into_owned(),
        common_dir: common_dir.to_string_lossy().into_owned(),
        head_branch,
        head_oid,
        has_gitmodules,
        has_textconv,
        submodule_recurse,
        worktrees,
    };
    let stdout = io::stdout();
    let mut lock = stdout.lock();
    if serde_json::to_writer(&mut lock, &output).is_err() || lock.write_all(b"\n").is_err() {
        return 1;
    }
    0
}

#[cfg(test)]
mod tests {
    use super::scan_config_flags;

    #[test]
    fn detects_textconv_and_submodule_recurse() {
        let (tc, sub) = scan_config_flags(
            "[core]\n\tbare = false\n[diff \"pdf\"]\n\ttextconv = pdftotext\n[submodule]\n\trecurse = true\n",
        );
        assert!(tc);
        assert_eq!(sub, Some(true));
    }

    #[test]
    fn clean_config_has_no_textconv() {
        let (tc, sub) = scan_config_flags("[core]\n\trepositoryformatversion = 0\n");
        assert!(!tc);
        assert_eq!(sub, None);
    }
}
