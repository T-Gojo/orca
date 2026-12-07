mod cow_clone;
mod git_probe;
mod hook_client;
mod process_metrics;
mod usage_scanner;

use std::env;
use std::path::Path;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let Some(cmd) = args.first().map(String::as_str) else {
        std::process::exit(2);
    };
    let code = match cmd {
        "process-metrics" => {
            let with_names = args.iter().any(|a| a == "--names");
            process_metrics::run_process_metrics(with_names)
        }
        "darwin-footprints" => process_metrics::run_darwin_footprints(),
        "cow-clone" => {
            if args.len() < 3 {
                2
            } else {
                cow_clone::run_cow_clone(Path::new(&args[1]), Path::new(&args[2]))
            }
        }
        "git-probe" => {
            if args.len() < 2 {
                2
            } else {
                git_probe::run_git_probe(Path::new(&args[1]))
            }
        }
        "hook-query" => {
            let kind = args.get(1).map(String::as_str).unwrap_or("");
            let mut agent = "claude";
            let mut session = "";
            let mut idx = 2;
            while idx < args.len() {
                match args[idx].as_str() {
                    "--agent" if idx + 1 < args.len() => {
                        agent = &args[idx + 1];
                        idx += 2;
                    }
                    "--session" if idx + 1 < args.len() => {
                        session = &args[idx + 1];
                        idx += 2;
                    }
                    _ => idx += 1,
                }
            }
            hook_client::run_hook_query(kind, agent, session)
        }
        "scan-fork-usage" => usage_scanner::run_scan_fork_usage(),
        _ => 2,
    };
    std::process::exit(code);
}
