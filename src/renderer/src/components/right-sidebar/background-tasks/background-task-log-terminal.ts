import { useAppStore } from '@/store/index'
import { isWindowsDesktopClient } from '@/lib/files/os-open/windows-path-access'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'

/** Fork: follows a background shell's live log in a plain terminal tab instead of custom UI (FORK.md §13). */

function posixQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export type FollowLogHeader = { title: string; pid: number | null; cwd: string | null }

const NO_OUTPUT_YET =
  '(No output yet: the command has not printed anything. New lines appear here as it writes.)'

function headerLines(header: FollowLogHeader | undefined): string[] {
  if (!header) {
    return []
  }
  const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim().slice(0, 160)
  const where = [
    header.pid !== null ? `PID ${header.pid}` : null,
    header.cwd ? `in ${oneLine(header.cwd)}` : null
  ]
  return [
    `Following background task: ${oneLine(header.title)}`,
    ...(where.some(Boolean) ? [where.filter(Boolean).join(' · ')] : [])
  ]
}

// Why the header: a quiet command (e.g. `sleep`) leaves the log empty, which looked like the wrong terminal.
export function buildFollowLogCommand(
  outputPath: string,
  windows: boolean,
  header?: FollowLogHeader
): string {
  const lines = headerLines(header)
  if (windows) {
    const ps = (value: string): string => `'${value.replace(/'/g, "''")}'`
    const path = ps(outputPath)
    const intro = lines.map((line) => `Write-Host ${ps(line)}; `).join('')
    return `${intro}if ((Get-Item -LiteralPath ${path}).Length -eq 0) { Write-Host ${ps(NO_OUTPUT_YET)} }; Get-Content -Wait -Tail 200 -LiteralPath ${path}`
  }
  const path = posixQuote(outputPath)
  const intro = lines.length > 0 ? `printf '%s\\n' ${lines.map(posixQuote).join(' ')}; ` : ''
  return `${intro}[ -s ${path} ] || printf '%s\\n' ${posixQuote(NO_OUTPUT_YET)}; tail -n 200 -F ${path}`
}

export function openBackgroundTaskLogTerminal(args: {
  worktreeId: string
  outputPath: string
  header?: FollowLogHeader
}): boolean {
  if (activateAndRevealWorkspace(args.worktreeId) === false) {
    return false
  }
  const store = useAppStore.getState()
  store.createTab(args.worktreeId, undefined, undefined, {
    pendingStartup: {
      command: buildFollowLogCommand(args.outputPath, isWindowsDesktopClient(), args.header)
    },
    viewMode: 'terminal'
  })
  store.setActiveTabType('terminal', args.worktreeId)
  return true
}
