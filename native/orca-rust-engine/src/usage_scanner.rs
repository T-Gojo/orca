use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ScanInput {
    #[serde(default)]
    kiro_home: String,
    #[serde(default)]
    vibe_home: String,
    #[serde(default)]
    kiro_stamps: HashMap<String, String>,
    #[serde(default)]
    vibe_stamps: HashMap<String, String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct KiroTurnExtract {
    ended: String,
    model: Option<String>,
    credits: f64,
    requests: f64,
    percent: f64,
    user_prompt_length: f64,
    assistant_response_length: f64,
    logged_chars: usize,
    input_tokens: f64,
    output_tokens: f64,
    cache_tokens: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct KiroSessionExtract {
    path: String,
    stamp: String,
    session_id: String,
    window: f64,
    turns: Vec<KiroTurnExtract>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VibeDeltaExtract {
    updated_at: f64,
    input_tokens: f64,
    output_tokens: f64,
    cache_tokens: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VibeSessionExtract {
    dir: String,
    stamp: String,
    session_id: String,
    model: Option<String>,
    account_bucket: String,
    deltas: Vec<VibeDeltaExtract>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanOutput {
    kiro: Vec<KiroSessionExtract>,
    vibe: Vec<VibeSessionExtract>,
}

fn mtime_ms(path: &Path) -> u128 {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn stamp_of(paths: &[PathBuf]) -> String {
    paths
        .iter()
        .map(|p| mtime_ms(p).to_string())
        .collect::<Vec<_>>()
        .join(":")
}

fn num_of(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().filter(|f| f.is_finite()).unwrap_or(0.0),
        Some(Value::String(s)) => s.parse::<f64>().ok().filter(|f| f.is_finite()).unwrap_or(0.0),
        _ => 0.0,
    }
}

fn read_kiro_assistant_chars(log_path: &Path) -> HashMap<String, usize> {
    let mut map = HashMap::new();
    let Ok(file) = fs::File::open(log_path) else {
        return map;
    };
    let reader = BufReader::with_capacity(64 * 1024, file);
    for line in reader.lines().map_while(Result::ok) {
        if !line.contains("\"AssistantMessage\"") {
            continue;
        }
        let Ok(record) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let Some(data) = record.get("data").and_then(Value::as_object) else {
            continue;
        };
        let Some(msg_id) = data.get("message_id").and_then(Value::as_str) else {
            continue;
        };
        let content = data.get("content").cloned().unwrap_or(Value::String(String::new()));
        let len = serde_json::to_string(&content).map(|s| s.len()).unwrap_or(2);
        map.insert(msg_id.to_string(), len);
    }
    map
}

fn parse_one_kiro_session(json_path: &Path, stamp: String) -> Option<KiroSessionExtract> {
    let raw = fs::read_to_string(json_path).ok()?;
    let session: Value = serde_json::from_str(&raw).ok()?;
    let stem = json_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    let session_id = session
        .get("session_id")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or(stem);
    let state = session.get("session_state").and_then(Value::as_object);
    let window_val = state
        .and_then(|s| s.get("rts_model_state"))
        .and_then(|m| m.get("model_info"))
        .map(|i| num_of(i.get("context_window_tokens")))
        .filter(|&w| w > 0.0)
        .unwrap_or(1_000_000.0);
    let turns_val = state
        .and_then(|s| s.get("conversation_metadata"))
        .and_then(|c| c.get("user_turn_metadatas"))
        .and_then(Value::as_array)?;
    let log_path = json_path.with_extension("jsonl");
    let chars_by_msg = read_kiro_assistant_chars(&log_path);
    let mut turns = Vec::with_capacity(turns_val.len());
    for turn_val in turns_val {
        let Some(turn) = turn_val.as_object() else {
            continue;
        };
        let Some(ended) = turn.get("end_timestamp").and_then(Value::as_str) else {
            continue;
        };
        let credits = turn
            .get("metering_usage")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_object)
                    .filter(|e| e.get("unit").and_then(Value::as_str) == Some("credit"))
                    .map(|e| num_of(e.get("value")))
                    .sum::<f64>()
            })
            .unwrap_or(0.0);
        let requests = num_of(turn.get("total_request_count")).max(1.0);
        let final_pct = num_of(turn.get("final_context_usage_percentage"));
        let percent = if final_pct != 0.0 {
            final_pct
        } else {
            num_of(turn.get("context_usage_percentage"))
        };
        let logged_chars = turn
            .get("message_ids")
            .and_then(Value::as_array)
            .map(|ids| {
                ids.iter()
                    .filter_map(Value::as_str)
                    .map(|id| chars_by_msg.get(id).copied().unwrap_or(0))
                    .sum::<usize>()
            })
            .unwrap_or(0);
        turns.push(KiroTurnExtract {
            ended: ended.to_string(),
            model: turn.get("model").and_then(Value::as_str).map(str::to_string),
            credits,
            requests,
            percent,
            user_prompt_length: num_of(turn.get("user_prompt_length")),
            assistant_response_length: num_of(turn.get("assistant_response_length")),
            logged_chars,
            input_tokens: num_of(turn.get("input_token_count")),
            output_tokens: num_of(turn.get("output_token_count")),
            cache_tokens: num_of(turn.get("cache_read_input_token_count"))
                + num_of(turn.get("cache_write_input_token_count")),
        });
    }
    Some(KiroSessionExtract {
        path: json_path.to_string_lossy().into_owned(),
        stamp,
        session_id,
        window: window_val,
        turns,
    })
}

fn parse_one_vibe_session(dir: &Path, session_id: &str, stamp: String) -> VibeSessionExtract {
    let meta = fs::read_to_string(dir.join("meta.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let cfg = meta.as_ref().and_then(|m| m.get("config")).and_then(Value::as_object);
    let model = cfg
        .and_then(|c| c.get("active_model").and_then(Value::as_str).filter(|s| !s.is_empty()))
        .or_else(|| cfg.and_then(|c| c.get("model_name").and_then(Value::as_str).filter(|s| !s.is_empty())))
        .map(str::to_string);

    let owner = fs::read_to_string(dir.join("owner.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let acct = owner.as_ref().and_then(|o| o.get("account")).and_then(Value::as_object);
    let org = acct.and_then(|a| a.get("organizationId")).and_then(Value::as_str).unwrap_or("");
    let uid = acct.and_then(|a| a.get("userId")).and_then(Value::as_str).unwrap_or("");
    let account_bucket = if !org.is_empty() && !uid.is_empty() {
        format!("{org}+{uid}")
    } else {
        String::new()
    };

    let mut segments: Vec<PathBuf> = fs::read_dir(dir.join("journal"))
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("jsonl"))
        .collect();
    segments.sort();

    let (mut high_cached, mut high_input, mut high_output) = (0.0_f64, 0.0_f64, 0.0_f64);
    let mut deltas = Vec::new();
    for seg in segments {
        let Ok(file) = fs::File::open(seg) else {
            continue;
        };
        let reader = BufReader::with_capacity(64 * 1024, file);
        for line in reader.lines().map_while(Result::ok) {
            if !line.contains("tokenUsage") {
                continue;
            }
            let Ok(rec) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if rec.get("type").and_then(Value::as_str) != Some("projection_delta") {
                continue;
            }
            let Some(delta_arr) = rec
                .get("payload")
                .and_then(|p| p.get("delta"))
                .and_then(Value::as_array)
            else {
                continue;
            };
            let mut found = None;
            for entry in delta_arr {
                let Some(sess) = entry
                    .get("state")
                    .and_then(|s| s.get("session"))
                    .and_then(Value::as_object)
                else {
                    continue;
                };
                let Some(tu) = sess.get("tokenUsage").and_then(Value::as_object) else {
                    continue;
                };
                found = Some((
                    num_of(tu.get("cachedInputTokens")),
                    num_of(tu.get("inputTokens")),
                    num_of(tu.get("outputTokens")),
                    num_of(sess.get("updatedAt")),
                ));
                break;
            }
            let Some((cached, input, output, updated_at)) = found else {
                continue;
            };
            if updated_at <= 0.0 {
                continue;
            }
            let d_cached = (cached - high_cached).max(0.0);
            let d_input = (input - high_input).max(0.0);
            let d_output = (output - high_output).max(0.0);
            high_cached = high_cached.max(cached);
            high_input = high_input.max(input);
            high_output = high_output.max(output);
            let cache_tokens = d_cached.min(d_input);
            let input_tokens = d_input - cache_tokens;
            if input_tokens + d_output + cache_tokens <= 0.0 {
                continue;
            }
            deltas.push(VibeDeltaExtract {
                updated_at,
                input_tokens,
                output_tokens: d_output,
                cache_tokens,
            });
        }
    }

    VibeSessionExtract {
        dir: dir.to_string_lossy().into_owned(),
        stamp,
        session_id: session_id.to_string(),
        model,
        account_bucket,
        deltas,
    }
}

fn parallel_map<T: Send, R: Send>(items: Vec<T>, worker: impl Fn(T) -> Option<R> + Sync) -> Vec<R> {
    if items.is_empty() {
        return Vec::new();
    }
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().clamp(1, 8))
        .unwrap_or(4)
        .min(items.len());
    let queue = Mutex::new(items.into_iter());
    let results = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| {
                let mut local = Vec::new();
                loop {
                    let next = queue.lock().ok().and_then(|mut q| q.next());
                    let Some(item) = next else {
                        break;
                    };
                    if let Some(res) = worker(item) {
                        local.push(res);
                    }
                }
                if !local.is_empty() {
                    if let Ok(mut out) = results.lock() {
                        out.extend(local);
                    }
                }
            });
        }
    });
    results.into_inner().unwrap_or_default()
}

pub fn run_scan_fork_usage() -> i32 {
    let mut input_bytes = Vec::new();
    if io::stdin().lock().read_to_end(&mut input_bytes).is_err() {
        return 1;
    }
    let input: ScanInput = serde_json::from_slice(&input_bytes).unwrap_or_default();

    let mut kiro_todo = Vec::new();
    if !input.kiro_home.is_empty() {
        let kiro_dir = Path::new(&input.kiro_home).join("sessions").join("cli");
        if let Ok(entries) = fs::read_dir(&kiro_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("json") {
                    continue;
                }
                let log_path = path.with_extension("jsonl");
                let stamp = stamp_of(&[path.clone(), log_path]);
                let key = path.to_string_lossy().into_owned();
                if input.kiro_stamps.get(&key) == Some(&stamp) {
                    continue;
                }
                kiro_todo.push((path, stamp));
            }
        }
    }

    let mut vibe_todo = Vec::new();
    if !input.vibe_home.is_empty() {
        let vibe_root = Path::new(&input.vibe_home)
            .join("logs")
            .join("session")
            .join("unified");
        if let Ok(entries) = fs::read_dir(&vibe_root) {
            for entry in entries.flatten() {
                let dir = entry.path();
                if !dir.is_dir() {
                    continue;
                }
                let Some(name) = dir.file_name().and_then(|s| s.to_str()).map(str::to_string)
                else {
                    continue;
                };
                let stamp = stamp_of(&[
                    dir.join("meta.json"),
                    dir.join("owner.json"),
                    dir.join("journal"),
                ]);
                let key = dir.to_string_lossy().into_owned();
                if input.vibe_stamps.get(&key) == Some(&stamp) {
                    continue;
                }
                vibe_todo.push((dir, name, stamp));
            }
        }
    }

    let kiro = parallel_map(kiro_todo, |(path, stamp)| parse_one_kiro_session(&path, stamp));
    let vibe = parallel_map(vibe_todo, |(dir, name, stamp)| {
        Some(parse_one_vibe_session(&dir, &name, stamp))
    });

    let out = ScanOutput { kiro, vibe };
    let stdout = io::stdout();
    let mut lock = stdout.lock();
    if serde_json::to_writer(&mut lock, &out).is_err() || lock.write_all(b"\n").is_err() {
        return 1;
    }
    0
}
