# Fork (FORK.md §21): quit Orca, rebuild and package it, then relaunch it, as the logged-in user.
# Run from a one-off Interactive/Limited scheduled task, never from SSH (os error 448, session 0).
# Writes $env:USERPROFILE\orca-build.log; it ends with a `DONE <date>` line (match it case-sensitively:
# pnpm also prints "Done in …").
$ErrorActionPreference = 'Continue'
$log = "$env:USERPROFILE\orca-build.log"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$unpacked = "$repo\dist\win-unpacked"
"START $(Get-Date)" | Out-File $log -Encoding utf8
Get-Process Orca -ErrorAction SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }
for ($i = 0; $i -lt 30; $i++) { if (-not (Get-Process | Where-Object { $_.Path -like "$unpacked*" })) { break }; Start-Sleep 1 }
Get-Process | Where-Object { $_.Path -like "$unpacked*" } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep 2
"QUIT_DONE remaining=$((Get-Process | Where-Object { $_.Path -like "$unpacked*" }).Count)" | Out-File $log -Append -Encoding utf8
Set-Location $repo
& pnpm install --frozen-lockfile *>&1 | Out-File $log -Append -Encoding utf8
& pnpm run build *>&1 | Out-File $log -Append -Encoding utf8
"BUILD_EXIT $LASTEXITCODE" | Out-File $log -Append -Encoding utf8
& pnpm run ensure:electron-runtime *>&1 | Out-File $log -Append -Encoding utf8
& pnpm exec electron-builder --config config/electron-builder.config.cjs --dir *>&1 | Out-File $log -Append -Encoding utf8
"PACK_EXIT $LASTEXITCODE" | Out-File $log -Append -Encoding utf8
Start-Process "$unpacked\Orca.exe"
"DONE $(Get-Date)" | Out-File $log -Append -Encoding utf8
