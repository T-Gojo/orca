#!/bin/sh
# Fork (FORK.md §8): UserPromptSubmit hook for every coordinator CLI (Claude Code settings.json,
# Codex ~/.codex/hooks.json, Kiro ~/.kiro/hooks/orca-auto-delegation.json, Mistral Vibe's pre_agent
# in ~/.vibe/hooks.toml; ORCA_DELEGATION_AGENT names the CLI, default claude). In an Orca terminal it adds the `orca delegation advice` note
# (workers with quota, delegate by default) to each prompt.
# Note (§16): Rikugan is strictly on-demand — never auto-queried here unless explicitly asked via MCP.
input=$(cat)
[ -n "${ORCA_PANE_KEY-}${ORCA_AGENT_PANE-}" ] || exit 0
[ -z "${ORCA_DELEGATION_WORKER-}" ] || exit 0
[ "${ORCA_AUTO_DELEGATION-}" != off ] || exit 0

# A worker started without --account has no env marker: remember its session from the dispatch brief.
# Key by the payload's session_id when present; CLIs whose payload has none key by the Orca pane.
marks="${TMPDIR:-/tmp}/orca-delegation-workers"
session=$(printf '%s' "$input" | grep -o '"session_id" *: *"[^"]*"' | head -n 1 | sed 's/.*"\([^"]*\)"$/\1/')
key="${session:-${ORCA_PANE_KEY:-}}"
case "$input" in
  *"Please carry out this task from my Orca coordinator"* | *"You are working inside Orca, a multi-agent IDE."*)
    [ -n "$key" ] && { mkdir -p "$marks" && : >"$marks/$key"; }
    exit 0
    ;;
esac
[ -z "$key" ] || [ ! -f "$marks/$key" ] || exit 0

agent="${ORCA_DELEGATION_AGENT:-claude}"
# Fast native Rust path (<2ms via loopback HTTP); falls back to Node CLI only on exit 2.
if [ -z "${ORCA_CLI_COMMAND-}" ]; then
  for engine in "${ORCA_RUST_ENGINE_BIN-}" "$HOME/.orca/bin/orca-rust-engine" "/Applications/Orca.app/Contents/MacOS/orca-rust-engine"; do
    if [ -n "$engine" ] && [ -x "$engine" ]; then
      "$engine" hook-query delegation-advice --agent "$agent" ${key:+--session "$key"} 2>/dev/null
      rc=$?
      [ "$rc" -eq 0 ] && exit 0
      break
    fi
  done
fi
cli=${ORCA_CLI_COMMAND-}
if [ -z "$cli" ]; then
  if [ -n "${ORCA_DEV_REPO_ROOT-}" ] && command -v orca-dev >/dev/null 2>&1; then cli=orca-dev; else cli=orca; fi
fi
# Vibe reads pre_agent stdout only as a JSON object; plain text counts as a failed hook.
if [ "$agent" = mistral-vibe ]; then
  advice=$($cli delegation advice --agent "$agent" ${key:+--session "$key"} 2>/dev/null ||
    $cli delegation advice --agent "$agent" 2>/dev/null)
  [ -n "$advice" ] || exit 0
  printf '%s\n' "$advice" | awk 'BEGIN { ORS = ""; printf "{\"hook_specific_output\":{\"additional_context\":\"" }
    { gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); gsub(/\t/, "\\t"); gsub(/\r/, "\\r"); if (NR > 1) printf "\\n"; printf "%s", $0 }
    END { printf "\"}}" }'
  exit 0
fi
# Word splitting is intended: ORCA_CLI_COMMAND may carry its own arguments.
# An older CLI without --session still gets the full brief.
$cli delegation advice --agent "$agent" ${key:+--session "$key"} 2>/dev/null ||
  $cli delegation advice --agent "$agent" 2>/dev/null
exit 0
