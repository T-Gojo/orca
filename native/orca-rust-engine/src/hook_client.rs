use serde::{Deserialize, Serialize};
use std::env;
use std::fs::File;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::time::{Duration, Instant};

const CONNECT_TIMEOUT: Duration = Duration::from_millis(450);
const QUERY_TIMEOUT: Duration = Duration::from_millis(2500);
const ENDPOINT_FILE_BYTE_LIMIT: u64 = 64 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HookQueryRequest<'a> {
    agent: &'a str,
    session: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    self_account: Option<String>,
    pane_key: String,
    terminal_handle: String,
    worktree_id: String,
}

fn claude_session_account() -> Option<String> {
    if env_var("CLAUDECODE") != "1" {
        return None;
    }
    for var_name in ["CLAUDE_CONFIG_DIR", "ORCA_CLAUDE_PROFILE_POINTER"] {
        let val = env_var(var_name);
        let Some(pos) = val.to_ascii_lowercase().find("claude-profiles") else {
            continue;
        };
        let after = &val[pos + "claude-profiles".len()..];
        let mut chars = after.chars();
        if !matches!(chars.next(), Some('/' | '\\')) {
            continue;
        }
        let rest = chars.as_str();
        let uuid: String = rest.chars().take_while(|&c| c != '/' && c != '\\').collect();
        if uuid.len() == 36 && uuid.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
            return Some(uuid);
        }
    }
    None
}

#[derive(Deserialize)]
struct HookQueryResponse {
    #[serde(default)]
    text: String,
}

fn env_var(name: &str) -> String {
    env::var_os(name)
        .map(|v| v.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn read_endpoint_file(path_str: &str) -> String {
    if path_str.is_empty() {
        return String::new();
    }
    let mut text = String::new();
    if File::open(path_str)
        .and_then(|f| f.take(ENDPOINT_FILE_BYTE_LIMIT).read_to_string(&mut text))
        .is_err()
    {
        text.clear();
    }
    text
}

fn parse_endpoint_value(text: &str, key: &str) -> Option<String> {
    for raw in text.lines().rev() {
        let line = raw.trim();
        let rest = if let Some(r) = line.strip_prefix("export ") {
            r
        } else if line.len() >= 4 && line[..4].eq_ignore_ascii_case("set ") {
            &line[4..]
        } else {
            line
        };
        let Some((name, val)) = rest.split_once('=') else {
            continue;
        };
        if name.trim() == key {
            let v = val.trim();
            let unquoted = if (v.starts_with('\'') && v.ends_with('\''))
                || (v.starts_with('"') && v.ends_with('"'))
            {
                &v[1..v.len() - 1]
            } else {
                v
            };
            return Some(unquoted.to_string());
        }
    }
    None
}

fn arm_stream(stream: &TcpStream, deadline: Instant) -> bool {
    let rem = deadline.saturating_duration_since(Instant::now());
    !rem.is_zero()
        && stream.set_read_timeout(Some(rem)).is_ok()
        && stream.set_write_timeout(Some(rem)).is_ok()
}

fn post_json_loopback(port: u16, token: &str, pathname: &str, body: &[u8]) -> Option<(u16, Vec<u8>)> {
    if port == 0 || token.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return None;
    }
    let mut req = format!(
        "POST {pathname} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\
         Content-Type: application/json\r\n\
         X-Orca-Agent-Hook-Token: {token}\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    )
    .into_bytes();
    req.extend_from_slice(body);

    let deadline = Instant::now() + QUERY_TIMEOUT;
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut stream = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT).ok()?;
    if !arm_stream(&stream, deadline) || stream.write_all(&req).is_err() || !arm_stream(&stream, deadline)
    {
        return None;
    }
    let mut raw_resp = Vec::with_capacity(2048);
    let _ = stream.take(256 * 1024).read_to_end(&mut raw_resp);
    let header_end = raw_resp.windows(4).position(|w| w == b"\r\n\r\n")?;
    let head_str = std::str::from_utf8(&raw_resp[..header_end]).ok()?;
    let status_line = head_str.lines().next()?;
    let status_code = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())?;
    Some((status_code, raw_resp[header_end + 4..].to_vec()))
}

fn write_formatted_brief(kind: &str, agent: &str, text: &str) {
    let mut out = io::stdout().lock();
    if kind == "session-peers" && agent == "antigravity" {
        if text.is_empty() {
            let _ = out.write_all(b"{}\n");
        } else {
            let payload = serde_json::json!({
                "injectSteps": [{ "systemMessage": { "systemMessage": text } }]
            });
            let _ = serde_json::to_writer(&mut out, &payload);
            let _ = out.write_all(b"\n");
        }
        return;
    }
    if kind == "delegation-advice" && agent == "mistral-vibe" {
        if !text.is_empty() {
            let payload = serde_json::json!({
                "hook_specific_output": { "additional_context": text }
            });
            let _ = serde_json::to_writer(&mut out, &payload);
        }
        return;
    }
    if !text.is_empty() {
        let _ = out.write_all(text.as_bytes());
        if !text.ends_with('\n') {
            let _ = out.write_all(b"\n");
        }
    }
}

/// Exit 0 = answered definitively (including fast no-op); Exit 2 = fallback to Node CLI.
pub fn run_hook_query(kind: &str, agent: &str, session: &str) -> i32 {
    let endpoint_path = env_var("ORCA_AGENT_HOOK_ENDPOINT");
    if kind == "session-peers" && !endpoint_path.is_empty() {
        if let Some(dir) = Path::new(&endpoint_path).parent() {
            let disabled_marker = dir.join("session-peers-disabled");
            if disabled_marker.is_file() {
                write_formatted_brief(kind, agent, "");
                return 0;
            }
        }
    }

    let endpoint_text = read_endpoint_file(&endpoint_path);
    let coord = |k: &str| parse_endpoint_value(&endpoint_text, k).unwrap_or_else(|| env_var(k));
    let Ok(port) = coord("ORCA_AGENT_HOOK_PORT").parse::<u16>() else {
        return 2;
    };
    let token = coord("ORCA_AGENT_HOOK_TOKEN");
    if token.is_empty() {
        return 2;
    }
    let pathname = match kind {
        "delegation-advice" => "/hook-query/delegation-advice",
        "session-peers" => "/hook-query/session-peers",
        _ => return 2,
    };
    let req_payload = HookQueryRequest {
        agent,
        session,
        self_account: claude_session_account(),
        pane_key: env_var("ORCA_PANE_KEY"),
        terminal_handle: env_var("ORCA_TERMINAL_HANDLE"),
        worktree_id: env_var("ORCA_WORKTREE_ID"),
    };
    let Ok(body) = serde_json::to_vec(&req_payload) else {
        return 2;
    };
    let Some((status, resp_bytes)) = post_json_loopback(port, &token, pathname, &body) else {
        return 2;
    };
    if status != 200 {
        return 2;
    }
    let Ok(parsed) = serde_json::from_slice::<HookQueryResponse>(&resp_bytes) else {
        return 2;
    };
    write_formatted_brief(kind, agent, &parsed.text);
    0
}

#[cfg(test)]
mod tests {
    use super::parse_endpoint_value;

    #[test]
    fn parses_posix_and_windows_endpoint_files() {
        let posix = "export ORCA_AGENT_HOOK_PORT='51234'\nexport ORCA_AGENT_HOOK_TOKEN=\"abc-123\"\n";
        assert_eq!(
            parse_endpoint_value(posix, "ORCA_AGENT_HOOK_PORT").as_deref(),
            Some("51234")
        );
        assert_eq!(
            parse_endpoint_value(posix, "ORCA_AGENT_HOOK_TOKEN").as_deref(),
            Some("abc-123")
        );
        let win = "set ORCA_AGENT_HOOK_PORT=60111\r\nset ORCA_AGENT_HOOK_TOKEN=tok99\r\n";
        assert_eq!(
            parse_endpoint_value(win, "ORCA_AGENT_HOOK_PORT").as_deref(),
            Some("60111")
        );
        assert_eq!(
            parse_endpoint_value(win, "ORCA_AGENT_HOOK_TOKEN").as_deref(),
            Some("tok99")
        );
    }
}
