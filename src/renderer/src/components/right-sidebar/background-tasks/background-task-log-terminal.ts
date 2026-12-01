import { useAppStore } from '@/store/index'
import { isWindowsDesktopClient } from '@/lib/files/os-open/windows-path-access'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'

/** Fork: follows a background shell's live log in a plain terminal tab instead of custom UI (FORK.md §13). */

function posixQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export function buildFollowLogCommand(outputPath: string, windows: boolean): string {
  return windows
    ? `Get-Content -Wait -Tail 200 -LiteralPath '${outputPath.replace(/'/g, "''")}'`
    : `tail -n 200 -F ${posixQuote(outputPath)}`
}

export function openBackgroundTaskLogTerminal(args: {
  worktreeId: string
  outputPath: string
}): boolean {
  if (activateAndRevealWorkspace(args.worktreeId) === false) {
    return false
  }
  const store = useAppStore.getState()
  store.createTab(args.worktreeId, undefined, undefined, {
    pendingStartup: {
      command: buildFollowLogCommand(args.outputPath, isWindowsDesktopClient())
    },
    viewMode: 'terminal'
  })
  store.setActiveTabType('terminal', args.worktreeId)
  return true
}
