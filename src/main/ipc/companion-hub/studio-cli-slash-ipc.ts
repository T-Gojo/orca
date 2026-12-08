import { access, constants, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { isTuiAgent, TUI_AGENT_CONFIG } from '../../../shared/agent-launch/catalog/tui-agent-config'
import type {
  StudioCliSlashCommandRequest,
  StudioCliSlashCommandResult
} from '../../../shared/studio/studio-cli-slash-catalog'

// Fork: executes non-interactive official-CLI slash/subcommands (e.g. `agy -p "/usage"`, `agy -p "/help"`, `claude mcp list`, `<cli> --help`) safely.

const ESC_CHAR = String.fromCharCode(0x1b)
const BEL_CHAR = String.fromCharCode(0x07)
const ANSI_CSI_RE = new RegExp(`${ESC_CHAR}\\[[0-9;?]*[ -/]*[@-~]`, 'g')
const ANSI_OSC_RE = new RegExp(
  `${ESC_CHAR}\\][^${BEL_CHAR}${ESC_CHAR}]*(?:${BEL_CHAR}|${ESC_CHAR}\\\\)`,
  'g'
)

function stripAnsi(raw: string): string {
  return raw
    .replace(ANSI_OSC_RE, '')
    .replace(ANSI_CSI_RE, '')
    .replace(/\r\n/g, '\n')
    .replace(/^[^\n]*\r(?!\n)/gm, '')
}

export function buildSearchDirectories(): string[] {
  const home = homedir()
  const dirs: string[] = []
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    const appData = process.env.APPDATA ?? join(home, 'AppData', 'Roaming')
    dirs.push(
      join(localAppData, 'agy', 'bin'),
      join(home, '.local', 'bin'),
      join(appData, 'npm'),
      join(home, '.opencode', 'bin'),
      join(home, '.cargo', 'bin'),
      join(localAppData, 'Programs', 'Claude')
    )
  } else {
    dirs.push(
      join(home, '.local', 'bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      join(home, '.opencode', 'bin'),
      join(home, '.cargo', 'bin'),
      join(home, '.bun', 'bin'),
      '/usr/bin',
      '/bin'
    )
  }
  const envPath = process.env.PATH ?? ''
  for (const segment of envPath.split(delimiter)) {
    const trimmed = segment.trim()
    if (trimmed) {
      dirs.push(trimmed)
    }
  }
  return [...new Set(dirs)]
}

export async function resolveOfficialCliProgram(baseName: string): Promise<string> {
  const dirs = buildSearchDirectories()
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK
  for (const dir of dirs) {
    for (const ext of suffixes) {
      const candidate = join(dir, `${baseName}${ext}`)
      try {
        await access(candidate, mode)
        if (baseName === 'agy') {
          const resolved = await realpath(candidate).catch(() => candidate)
          if (resolved.replace(/\\/g, '/').includes('/Resources/app/bin/antigravity')) {
            continue
          }
        }
        return candidate
      } catch {
        // Check next directory.
      }
    }
  }
  return baseName
}

function buildCliArgv(
  agent: string,
  commandName: string,
  extraArgs: string
): { args: string[]; displayArgs: string } {
  const cmd = commandName.toLowerCase().replace(/^\//, '')
  const trimmedExtra = extraArgs.trim()

  if (agent === 'antigravity') {
    if (cmd === 'doctor' || cmd === 'version') {
      return { args: ['--version'], displayArgs: '--version' }
    }
    if (cmd === 'usage' || cmd === 'quota' || cmd === 'limits') {
      return { args: ['usage'], displayArgs: 'usage' }
    }
    if (cmd === 'agents' || cmd === 'agent') {
      return { args: ['agents'], displayArgs: 'agents' }
    }
    if (cmd === 'changelog') {
      return { args: ['changelog'], displayArgs: 'changelog' }
    }
    if (cmd === 'plugin' || cmd === 'plugins') {
      return { args: ['plugin', 'list'], displayArgs: 'plugin list' }
    }
    if (cmd === 'model' || cmd === 'models') {
      return { args: ['models'], displayArgs: 'models' }
    }
    if (cmd === 'mcp') {
      return { args: ['mcp', 'list'], displayArgs: 'mcp list' }
    }
    const slashPayload = trimmedExtra ? `/${cmd} ${trimmedExtra}` : `/${cmd}`
    return {
      args: ['-p', slashPayload, '--print-timeout', '18s'],
      displayArgs: `-p ${JSON.stringify(slashPayload)}`
    }
  }

  if (agent === 'claude' || agent === 'openclaude') {
    if (cmd === 'mcp') {
      return { args: ['mcp', 'list'], displayArgs: 'mcp list' }
    }
    if (cmd === 'plugin' || cmd === 'plugins') {
      return { args: ['plugin', 'list'], displayArgs: 'plugin list' }
    }
    if (cmd === 'agents') {
      return { args: ['agents'], displayArgs: 'agents' }
    }
    if (cmd === 'doctor' || cmd === 'version') {
      return { args: ['--version'], displayArgs: '--version' }
    }
    return { args: ['--help'], displayArgs: '--help' }
  }

  if (agent === 'opencode' || agent === 'opencode2') {
    if (cmd === 'model' || cmd === 'models') {
      return { args: ['models'], displayArgs: 'models' }
    }
    if (cmd === 'mcp' || cmd === 'mcps') {
      return { args: ['mcp', 'list'], displayArgs: 'mcp list' }
    }
    if (cmd === 'doctor' || cmd === 'version') {
      return { args: ['--version'], displayArgs: '--version' }
    }
    return { args: ['--help'], displayArgs: '--help' }
  }

  if (cmd === 'doctor' || cmd === 'version') {
    return { args: ['--version'], displayArgs: '--version' }
  }
  return { args: ['--help'], displayArgs: '--help' }
}

export async function executeStudioOfficialCliSlashCommand(
  raw: unknown
): Promise<StudioCliSlashCommandResult> {
  const startedAt = Date.now()
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      invocation: '',
      stdout: '',
      stderr: 'Invalid CLI slash command request.',
      durationMs: 0
    }
  }
  const rec: Partial<StudioCliSlashCommandRequest> = raw
  const agent = typeof rec.agent === 'string' && isTuiAgent(rec.agent) ? rec.agent : 'antigravity'
  const command = typeof rec.command === 'string' ? rec.command.slice(0, 64) : 'help'
  const argsText = typeof rec.args === 'string' ? rec.args.slice(0, 256) : ''
  const cwd = typeof rec.cwd === 'string' && rec.cwd.trim() ? rec.cwd.trim() : undefined

  const detectCmd = TUI_AGENT_CONFIG[agent].detectCmd
  const baseBin = detectCmd.split(/\s+/)[0] || agent
  const program = await resolveOfficialCliProgram(baseBin)
  const { args, displayArgs } = buildCliArgv(agent, command, argsText)
  const searchPath = buildSearchDirectories().join(delimiter)

  try {
    const res = await runProcess({
      program,
      args,
      ...(cwd ? { cwd } : {}),
      env: {
        ...process.env,
        PATH: searchPath,
        AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
        NO_COLOR: '1',
        CI: '1'
      },
      timeoutMs: 20_000,
      maxOutputBytes: 1024 * 1024
    })
    const durationMs = Date.now() - startedAt
    return {
      ok: res.code === 0 && !res.timedOut,
      invocation: `${baseBin} ${displayArgs}`,
      stdout: stripAnsi(res.stdout ?? '').trim(),
      stderr: res.timedOut
        ? `Timed out after 20s running ${baseBin} ${displayArgs}`
        : stripAnsi(res.stderr ?? '').trim(),
      durationMs
    }
  } catch (error: unknown) {
    const durationMs = Date.now() - startedAt
    const message = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      invocation: `${baseBin} ${displayArgs}`,
      stdout: '',
      stderr: message,
      durationMs
    }
  }
}
