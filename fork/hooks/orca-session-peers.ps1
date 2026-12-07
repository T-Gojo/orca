# Fork (FORK.md §23): Windows twin of orca-session-peers.sh. Prompt hook adding `orca peers --hook` (what the
# other live agent sessions are doing) in an Orca terminal, only when Connect sessions is on. -Agent claude|codex:
# UserPromptSubmit, plain text. -Agent antigravity: PreInvocation, a systemMessage step on a turn's first call.
param([string]$Agent = 'claude')
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$inputText = [Console]::In.ReadToEnd()
function Done { if ($Agent -eq 'antigravity') { [Console]::Out.Write("{}`n") }; exit 0 }
if (-not ($env:ORCA_PANE_KEY -or $env:ORCA_TERMINAL_HANDLE)) { Done }
if ($env:ORCA_SESSION_PEERS -eq 'off') { Done }
if ($Agent -eq 'antigravity' -and $inputText -match '"invocationNum"\s*:\s*(\d+)' -and [int]$Matches[1] -gt 1) { Done }
if ($env:ORCA_AGENT_HOOK_ENDPOINT) {
  $marker = Join-Path (Split-Path -Parent $env:ORCA_AGENT_HOOK_ENDPOINT) 'session-peers-disabled'
  if (Test-Path -LiteralPath $marker) { Done }
}
$session = if ($inputText -match '"session_id"\s*:\s*"([^"]*)"') { $Matches[1] } else { $env:ORCA_PANE_KEY }
$key = if ($session) { ($session -replace '[^A-Za-z0-9_-]', '_') } else { '' }
if ($key.Length -gt 120) { $key = $key.Substring(0, 120) }
if (-not $env:ORCA_CLI_COMMAND) {
  $rustCandidates = @($env:ORCA_RUST_ENGINE_BIN, (Join-Path $HOME '.orca\bin\orca-rust-engine.exe'))
  foreach ($eng in $rustCandidates) {
    if ($eng -and (Test-Path -LiteralPath $eng)) {
      $engArgs = @('hook-query', 'session-peers', '--agent', $Agent)
      if ($key) { $engArgs += @('--session', $key) }
      & $eng @engArgs 2>$null
      if ($LASTEXITCODE -eq 0) { exit 0 }
      break
    }
  }
}
$cli = if ($env:ORCA_CLI_COMMAND) { $env:ORCA_CLI_COMMAND } else { 'orca' }
$cliArgs = @('peers', '--hook')
if ($key) { $cliArgs += @('--session', $key) }
$brief = (& $cli @cliArgs 2>$null) -join "`n"
if (-not $brief) { Done }
if ($Agent -ne 'antigravity') { [Console]::Out.Write("$brief`n"); exit 0 }
$payload = @{ injectSteps = @(@{ systemMessage = @{ systemMessage = $brief } }) } | ConvertTo-Json -Depth 6 -Compress
[Console]::Out.Write("$payload`n")
exit 0
