use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};

#[derive(Serialize, Deserialize)]
struct LazyMcpMeta {
    command: String,
    args: Vec<String>,
    bin_mtime: u64,
}

enum LoopEvent {
    StdinLine(String),
    StdinEof,
    ChildLine(u64, String),
    ChildEof(u64),
}

struct ActiveChild {
    generation: u64,
    child: Child,
    stdin: ChildStdin,
    last_used: Instant,
}

fn cache_dir_path(key: &str) -> Option<PathBuf> {
    let safe_key: String = key
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let base = if cfg!(windows) {
        env::var_os("LOCALAPPDATA").map(PathBuf::from)
    } else {
        env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache"))
    }?;
    Some(base.join("orca-mcp-lazy").join(safe_key))
}

fn binary_mtime(cmd: &str) -> u64 {
    fs::metadata(cmd)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn spawn_mcp_process(cmd: &str, cmd_args: &[String]) -> io::Result<Child> {
    let mut c = Command::new(cmd);
    c.args(cmd_args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if env::var_os("NODE_OPTIONS").is_none() {
        c.env("NODE_OPTIONS", "--max-old-space-size=256");
    }
    c.spawn()
}

fn extract_raw_result(json_line: &str, expected_id: i64) -> Option<String> {
    let val: Value = serde_json::from_str(json_line.trim()).ok()?;
    if val.get("id").and_then(Value::as_i64) != Some(expected_id) {
        return None;
    }
    val.get("result").map(ToString::to_string)
}

fn probe_and_cache(dir: &Path, cmd: &str, cmd_args: &[String], mtime: u64) -> bool {
    let Ok(mut child) = spawn_mcp_process(cmd, cmd_args) else {
        return false;
    };
    let (Some(mut stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
        let _ = child.kill();
        let _ = child.wait();
        return false;
    };
    let mut reader = BufReader::new(stdout);

    let send_req = |stdin: &mut ChildStdin, reader: &mut BufReader<_>, id: i64, method: &str, params: Value| -> Option<String> {
        let msg = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        writeln!(stdin, "{msg}").ok()?;
        stdin.flush().ok()?;
        let mut line = String::new();
        loop {
            line.clear();
            let n = reader.read_line(&mut line).ok()?;
            if n == 0 {
                return None;
            }
            if let Some(res) = extract_raw_result(&line, id) {
                return Some(res);
            }
        }
    };

    let Some(init_raw) = send_req(
        &mut stdin,
        &mut reader,
        1,
        "initialize",
        json!({
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "orca-lazy-mcp", "version": "1.0.0" }
        }),
    ) else {
        let _ = child.kill();
        let _ = child.wait();
        return false;
    };

    let _ = writeln!(stdin, "{}", json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
    let _ = stdin.flush();

    let init_val: Value = serde_json::from_str(&init_raw).unwrap_or(Value::Null);
    let caps = init_val.get("capabilities");

    let tools_raw = if caps.and_then(|c| c.get("tools")).is_some() {
        send_req(&mut stdin, &mut reader, 2, "tools/list", json!({}))
    } else {
        Some("{\"tools\":[]}".to_string())
    };
    let prompts_raw = if caps.and_then(|c| c.get("prompts")).is_some() {
        send_req(&mut stdin, &mut reader, 3, "prompts/list", json!({}))
    } else {
        Some("{\"prompts\":[]}".to_string())
    };
    let resources_raw = if caps.and_then(|c| c.get("resources")).is_some() {
        send_req(&mut stdin, &mut reader, 4, "resources/list", json!({}))
    } else {
        Some("{\"resources\":[]}".to_string())
    };

    drop(stdin);
    let _ = child.kill();
    let _ = child.wait();

    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let meta = LazyMcpMeta {
        command: cmd.to_string(),
        args: cmd_args.to_vec(),
        bin_mtime: mtime,
    };
    let _ = fs::write(dir.join("initialize.json"), init_raw);
    if let Some(t) = tools_raw {
        let _ = fs::write(dir.join("tools.json"), t);
    }
    if let Some(p) = prompts_raw {
        let _ = fs::write(dir.join("prompts.json"), p);
    }
    if let Some(r) = resources_raw {
        let _ = fs::write(dir.join("resources.json"), r);
    }
    if let Ok(meta_str) = serde_json::to_string(&meta) {
        let _ = fs::write(dir.join("meta.json"), meta_str);
        return true;
    }
    false
}

fn ensure_cache_dir(key: &str, cmd: &str, cmd_args: &[String]) -> Option<PathBuf> {
    let dir = cache_dir_path(key)?;
    let mtime = binary_mtime(cmd);
    if let Ok(raw) = fs::read_to_string(dir.join("meta.json")) {
        if let Ok(meta) = serde_json::from_str::<LazyMcpMeta>(&raw) {
            if meta.command == cmd && meta.args == cmd_args && meta.bin_mtime == mtime && dir.join("initialize.json").exists() {
                return Some(dir);
            }
        }
    }
    if probe_and_cache(&dir, cmd, cmd_args, mtime) {
        Some(dir)
    } else {
        None
    }
}

fn write_stdout_line(line: &str) {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{line}");
    let _ = out.flush();
}

fn reply_from_cached_file(dir: &Path, filename: &str, req_id: &Value) -> bool {
    let Ok(raw_result) = fs::read_to_string(dir.join(filename)) else {
        return false;
    };
    let id_json = req_id.to_string();
    let mut out = io::stdout().lock();
    let _ = write!(out, "{{\"jsonrpc\":\"2.0\",\"id\":{id_json},\"result\":{raw_result}}}\n");
    let _ = out.flush();
    true
}

fn start_active_child(
    generation: u64,
    cmd: &str,
    cmd_args: &[String],
    init_params: &Value,
    tx: &mpsc::Sender<LoopEvent>,
) -> Option<ActiveChild> {
    let mut child = spawn_mcp_process(cmd, cmd_args).ok()?;
    let mut stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;

    let init_msg = json!({
        "jsonrpc": "2.0",
        "id": "__orca_lazy_init__",
        "method": "initialize",
        "params": init_params
    });
    writeln!(stdin, "{init_msg}").ok()?;
    writeln!(stdin, "{}", json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).ok()?;
    stdin.flush().ok()?;

    let tx_clone = tx.clone();
    thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            match line {
                Ok(text) => {
                    let trimmed = text.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if trimmed.contains("\"__orca_lazy_init__\"") {
                        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                            if val.get("id").and_then(Value::as_str) == Some("__orca_lazy_init__") {
                                continue;
                            }
                        }
                    }
                    if tx_clone.send(LoopEvent::ChildLine(generation, text)).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        let _ = tx_clone.send(LoopEvent::ChildEof(generation));
    });

    Some(ActiveChild {
        generation,
        child,
        stdin,
        last_used: Instant::now(),
    })
}

pub fn run_mcp_lazy_stdio(key: &str, idle_secs: u64, cmd: &str, cmd_args: &[String]) -> i32 {
    let cache_dir = ensure_cache_dir(key, cmd, cmd_args);
    let (tx, rx) = mpsc::channel::<LoopEvent>();

    let tx_stdin = tx.clone();
    thread::spawn(move || {
        let stdin = io::stdin();
        for line in stdin.lock().lines() {
            match line {
                Ok(text) => {
                    if tx_stdin.send(LoopEvent::StdinLine(text)).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        let _ = tx_stdin.send(LoopEvent::StdinEof);
    });

    let mut init_params = json!({
        "protocolVersion": "2024-11-05",
        "capabilities": {},
        "clientInfo": { "name": "orca-client", "version": "1.0.0" }
    });
    let mut active: Option<ActiveChild> = None;
    let mut generation: u64 = 0;
    let tick = Duration::from_secs(30.min(idle_secs.max(5)));

    loop {
        match rx.recv_timeout(tick) {
            Ok(LoopEvent::StdinEof) => break,
            Ok(LoopEvent::ChildLine(gen, line)) => {
                if active.as_ref().map(|a| a.generation) == Some(gen) {
                    if let Some(a) = active.as_mut() {
                        a.last_used = Instant::now();
                    }
                    write_stdout_line(&line);
                }
            }
            Ok(LoopEvent::ChildEof(gen)) => {
                if active.as_ref().map(|a| a.generation) == Some(gen) {
                    if let Some(mut old) = active.take() {
                        let _ = old.child.wait();
                    }
                }
            }
            Ok(LoopEvent::StdinLine(raw)) => {
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Some(child_ref) = active.as_mut() {
                    child_ref.last_used = Instant::now();
                    if writeln!(child_ref.stdin, "{trimmed}").and_then(|_| child_ref.stdin.flush()).is_ok() {
                        continue;
                    }
                    if let Some(mut broken) = active.take() {
                        let _ = broken.child.kill();
                        let _ = broken.child.wait();
                    }
                }

                let parsed: Option<Value> = serde_json::from_str(trimmed).ok();
                if let (Some(dir), Some(msg)) = (cache_dir.as_deref(), parsed.as_ref()) {
                    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
                    let id = msg.get("id");
                    let has_cursor = msg
                        .get("params")
                        .and_then(|p| p.get("cursor"))
                        .map(|c| !c.is_null())
                        .unwrap_or(false);

                    match method {
                        "initialize" => {
                            if let Some(p) = msg.get("params") {
                                init_params = p.clone();
                            }
                            if let Some(req_id) = id {
                                if reply_from_cached_file(dir, "initialize.json", req_id) {
                                    continue;
                                }
                            }
                        }
                        m if m.starts_with("notifications/") => {
                            continue;
                        }
                        "ping" => {
                            if let Some(req_id) = id {
                                write_stdout_line(&json!({ "jsonrpc": "2.0", "id": req_id, "result": {} }).to_string());
                            }
                            continue;
                        }
                        "tools/list" if !has_cursor => {
                            if let Some(req_id) = id {
                                if reply_from_cached_file(dir, "tools.json", req_id) {
                                    continue;
                                }
                            }
                        }
                        "prompts/list" if !has_cursor => {
                            if let Some(req_id) = id {
                                if reply_from_cached_file(dir, "prompts.json", req_id) {
                                    continue;
                                }
                            }
                        }
                        "resources/list" if !has_cursor => {
                            if let Some(req_id) = id {
                                if reply_from_cached_file(dir, "resources.json", req_id) {
                                    continue;
                                }
                            }
                        }
                        _ => {}
                    }
                }

                generation += 1;
                if let Some(mut spawned) = start_active_child(generation, cmd, cmd_args, &init_params, &tx) {
                    let _ = writeln!(spawned.stdin, "{trimmed}");
                    let _ = spawned.stdin.flush();
                    active = Some(spawned);
                } else if let Some(req_id) = parsed.as_ref().and_then(|m| m.get("id")) {
                    write_stdout_line(
                        &json!({
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": { "code": -32603, "message": format!("Failed to start lazy MCP server: {cmd}") }
                        })
                        .to_string(),
                    );
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if idle_secs > 0 {
                    let should_reap = active
                        .as_ref()
                        .map(|a| a.last_used.elapsed().as_secs() >= idle_secs)
                        .unwrap_or(false);
                    if should_reap {
                        if let Some(mut idle_child) = active.take() {
                            drop(idle_child.stdin);
                            let _ = idle_child.child.kill();
                            let _ = idle_child.child.wait();
                        }
                    }
                }
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    if let Some(mut running) = active.take() {
        drop(running.stdin);
        let _ = running.child.kill();
        let _ = running.child.wait();
    }
    0
}
