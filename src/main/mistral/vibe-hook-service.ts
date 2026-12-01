// Fork (FORK.md §10): Orca status hooks for Mistral Vibe (2.21+) in `$VIBE_HOME/hooks.toml`.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join, posix as pathPosix } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { buildWindowsAgentHookCurlPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import { createManagedCommandMatcher } from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import { wrapWindowsBatchHookCommand } from '../agent-hooks/installation/commands/windows-direct-cmd-hook-command'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import { writeManagedScript } from '../agent-hooks/installation/scripts/managed-hook-script-write'
import { refreshManagedScriptIfPresent } from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import {
  readTextFileRemote,
  writeTextFileRemoteAtomic
} from '../agent-hooks/installation/remote/hook-text-files-remote'
import {
  buildPosixHookPayloadCapture,
  buildPosixHookSpoolLines,
  buildWindowsHookEnvironmentGuardLines
} from '../agent-hooks/installation/scripts/hook-stdin-contract'
import { buildPosixAgentHookPostCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import {
  applyManagedVibeHooks,
  hasInlineVibeHooksArray,
  readManagedVibeHookNames,
  removeManagedVibeHooks,
  VIBE_MANAGED_HOOKS
} from './vibe-hooks-toml'

const POSIX_SCRIPT_FILE_NAME = 'mistral-vibe-hook.sh'
const WINDOWS_SCRIPT_FILE_NAME = 'mistral-vibe-hook.cmd'
const isManagedVibeCommand = createManagedCommandMatcher(POSIX_SCRIPT_FILE_NAME)
const INLINE_ARRAY_DETAIL =
  'hooks.toml declares `hooks = [...]` inline; convert it to [[hooks]] tables so Orca can add its own'

// VIBE_HOME relocates every Vibe file, hooks.toml included.
function getHooksPath(): string {
  return join(process.env.VIBE_HOME?.trim() || join(homedir(), '.vibe'), 'hooks.toml')
}

function getManagedScriptPath(): string {
  return getSharedManagedScriptPath(
    process.platform === 'win32' ? WINDOWS_SCRIPT_FILE_NAME : POSIX_SCRIPT_FILE_NAME
  )
}

// Vibe runs hooks in Git Bash or PowerShell on Windows; a bare .cmd path starts in both.
function getManagedCommand(scriptPath: string): string {
  return process.platform === 'win32'
    ? wrapWindowsBatchHookCommand(scriptPath)
    : wrapPosixHookCommand(scriptPath)
}

// Vibe treats any non-JSON stdout as a failed hook, and pre_tool gates the tool: stay silent and quick.
function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  if (target === 'local' && process.platform === 'win32') {
    return [
      '@echo off',
      'setlocal',
      'if defined ORCA_AGENT_HOOK_ENDPOINT if exist "%ORCA_AGENT_HOOK_ENDPOINT%" call "%ORCA_AGENT_HOOK_ENDPOINT%" 2>nul',
      ...buildWindowsHookEnvironmentGuardLines(),
      buildWindowsAgentHookCurlPostCommand('mistral-vibe'),
      'exit /b 0',
      ''
    ].join('\r\n')
  }
  return [
    '#!/bin/sh',
    ...buildPosixHookPayloadCapture(),
    ...buildPosixHookSpoolLines('mistral-vibe'),
    // Refresh endpoint credentials for PTYs surviving an Orca restart.
    'if [ -n "$ORCA_AGENT_HOOK_ENDPOINT" ] && [ -r "$ORCA_AGENT_HOOK_ENDPOINT" ]; then',
    '  . "$ORCA_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    'fi',
    'if [ -z "$ORCA_AGENT_HOOK_PORT" ] || [ -z "$ORCA_AGENT_HOOK_TOKEN" ] || [ -z "$ORCA_PANE_KEY" ]; then',
    '  spool_hook_event',
    '  exit 0',
    'fi',
    ...buildPosixAgentHookPostCommand('mistral-vibe').map((line, index, lines) =>
      index === lines.length - 1 ? `${line} >/dev/null 2>&1 || spool_hook_event` : line
    ),
    'exit 0',
    ''
  ].join('\n')
}

function status(
  configPath: string,
  state: AgentHookInstallState,
  detail: string | null,
  managedHooksPresent = false
): AgentHookInstallStatus {
  return { agent: 'mistral-vibe', state, configPath, managedHooksPresent, detail }
}

function statusFromText(configPath: string, text: string): AgentHookInstallStatus {
  const present = readManagedVibeHookNames(text, isManagedVibeCommand)
  const missing = VIBE_MANAGED_HOOKS.filter((hook) => !present.has(hook.name)).map(
    (hook) => hook.type
  )
  if (missing.length === 0) {
    return status(configPath, 'installed', null, true)
  }
  if (present.size === 0) {
    return status(
      configPath,
      hasInlineVibeHooksArray(text) ? 'error' : 'not_installed',
      hasInlineVibeHooksArray(text) ? INLINE_ARRAY_DETAIL : null
    )
  }
  return status(configPath, 'partial', `Managed hook missing for: ${missing.join(', ')}`, true)
}

/** Empty means missing; null means unreadable. */
function readHooksToml(path: string): string | null {
  try {
    return readFileSync(path, 'utf-8')
  } catch (error) {
    return isDefinitiveAbsence(error) ? '' : null
  }
}

// Atomic rename with a rolling backup, like the other TOML-config agents.
function writeHooksToml(path: string, text: string): void {
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true })
  let mode = 0o600
  if (existsSync(path)) {
    if (readHooksToml(path) === text) {
      return
    }
    try {
      mode = statSync(path).mode & 0o777
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
  }
  const tmpPath = join(dir, `.${Date.now()}-${randomUUID()}.tmp`)
  try {
    writeFileSync(tmpPath, text, { encoding: 'utf-8', mode: 0o600 })
    chmodSync(tmpPath, mode)
    if (existsSync(path)) {
      copyFileSync(path, `${path}.bak`)
    }
    renameSync(tmpPath, path)
  } finally {
    if (existsSync(tmpPath)) {
      try {
        unlinkSync(tmpPath)
      } catch {
        // best effort
      }
    }
  }
}

export class VibeHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getManagedScriptPath(), getManagedScript())
  }

  getStatus(): AgentHookInstallStatus {
    const path = getHooksPath()
    const text = readHooksToml(path)
    if (text === null) {
      return status(path, 'error', 'Could not read Vibe hooks.toml')
    }
    const result = statusFromText(path, text)
    return result.managedHooksPresent && !existsSync(getManagedScriptPath())
      ? { ...result, state: 'partial', detail: 'Managed hook script missing' }
      : result
  }

  install(): AgentHookInstallStatus {
    const path = getHooksPath()
    const text = readHooksToml(path)
    if (text === null || hasInlineVibeHooksArray(text)) {
      return this.getStatus()
    }
    const scriptPath = getManagedScriptPath()
    // Write the script first so hooks.toml never points at a missing file.
    writeManagedScript(scriptPath, getManagedScript())
    writeHooksToml(
      path,
      applyManagedVibeHooks(text, getManagedCommand(scriptPath), isManagedVibeCommand)
    )
    return this.getStatus()
  }

  /** SSH hosts run hooks through sh; Vibe's default home there. */
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const path = pathPosix.join(remoteHome, '.vibe', 'hooks.toml')
    const scriptPath = pathPosix.join(remoteHome, '.orca', 'agent-hooks', POSIX_SCRIPT_FILE_NAME)
    try {
      const text = (await readTextFileRemote(sftp, path)) ?? ''
      if (hasInlineVibeHooksArray(text)) {
        return status(path, 'error', INLINE_ARRAY_DETAIL)
      }
      await writeManagedScriptRemote(sftp, scriptPath, getManagedScript('posix'))
      const next = applyManagedVibeHooks(
        text,
        wrapPosixHookCommand(scriptPath),
        isManagedVibeCommand
      )
      await writeTextFileRemoteAtomic(sftp, path, next)
      return statusFromText(path, next)
    } catch (error) {
      return status(path, 'error', error instanceof Error ? error.message : String(error))
    }
  }

  remove(): AgentHookInstallStatus {
    const path = getHooksPath()
    const text = readHooksToml(path)
    if (text === null) {
      return this.getStatus()
    }
    const next = removeManagedVibeHooks(text, isManagedVibeCommand)
    if (next.changed) {
      writeHooksToml(path, next.text)
    }
    return this.getStatus()
  }
}

export const vibeHookService = new VibeHookService()
