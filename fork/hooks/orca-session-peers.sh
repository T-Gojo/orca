#!/bin/sh
# Fork (FORK.md §23): prompt hook adding `orca peers --hook` (what the other live agent sessions are doing)
# in an Orca terminal, only when Connect sessions is on in the Resources panel; after the first brief only
# what changed. Claude Code / Codex: UserPromptSubmit, plain text. Antigravity (ORCA_SESSION_PEERS_AGENT=
# antigravity): PreInvocation in ~/.gemini/config/hooks.json, a systemMessage step on a turn's first call.
input=$(cat)
agent="${ORCA_SESSION_PEERS_AGENT:-claude}"
noop() { [ "$agent" != antigravity ] || printf '{}\n'; exit 0; }
[ -n "${ORCA_PANE_KEY-}${ORCA_TERMINAL_HANDLE-}" ] || noop
[ "${ORCA_SESSION_PEERS-}" != off ] || noop
if [ "$agent" = antigravity ]; then
  # PreInvocation runs before every model call; only a turn's first one gets the brief.
  invocation=$(printf '%s' "$input" | grep -o '"invocationNum" *: *[0-9]*' | head -n 1 | sed 's/[^0-9]//g')
  [ "${invocation:-0}" -le 1 ] || noop
fi
session=$(printf '%s' "$input" | grep -o '"session_id" *: *"[^"]*"' | head -n 1 | sed 's/.*"\([^"]*\)"$/\1/')
key=$(printf '%s' "${session:-${ORCA_PANE_KEY:-}}" | tr -c 'A-Za-z0-9_-' '_' | cut -c1-120)
# Zero-spawn fast-exit when Connect sessions is off (marker written by AgentHookServer).
if [ -n "${ORCA_AGENT_HOOK_ENDPOINT-}" ] && [ -f "$(dirname "$ORCA_AGENT_HOOK_ENDPOINT")/session-peers-disabled" ]; then
  noop
fi
if [ -z "${ORCA_CLI_COMMAND-}" ]; then
  for engine in "${ORCA_RUST_ENGINE_BIN-}" "$HOME/.orca/bin/orca-rust-engine" "/Applications/Orca.app/Contents/MacOS/orca-rust-engine"; do
    if [ -n "$engine" ] && [ -x "$engine" ]; then
      "$engine" hook-query session-peers --agent "$agent" ${key:+--session "$key"} 2>/dev/null
      [ "$?" -eq 0 ] && exit 0
      break
    fi
  done
fi
cli=${ORCA_CLI_COMMAND-}
if [ -z "$cli" ]; then
  if [ -n "${ORCA_DEV_REPO_ROOT-}" ] && command -v orca-dev >/dev/null 2>&1; then cli=orca-dev; else cli=orca; fi
fi
# Word splitting is intended: ORCA_CLI_COMMAND may carry its own arguments.
brief=$($cli peers --hook ${key:+--session "$key"} 2>/dev/null)
if [ "$agent" != antigravity ]; then
  [ -z "$brief" ] || printf '%s\n' "$brief"
  exit 0
fi
[ -n "$brief" ] || noop
printf '%s\n' "$brief" | awk 'BEGIN { ORS = ""; printf "{\"injectSteps\":[{\"systemMessage\":{\"systemMessage\":\"" }
  { gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); gsub(/\t/, "\\t"); gsub(/\r/, "\\r"); if (NR > 1) printf "\\n"; printf "%s", $0 }
  END { printf "\"}}]}\n" }'
exit 0
