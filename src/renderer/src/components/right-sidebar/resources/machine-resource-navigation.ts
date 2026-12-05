import { useAppStore } from '@/store/index'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { resolveTerminalTabIdForPtyId } from '@/lib/workspace/tabs/terminal-tab-for-pty-id'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { MachineResourceRow } from '../../../../../shared/diagnostics/machine-resources-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  navigateResourceSessionToTab,
  openResourceChat
} from '../../status-bar/resources/session-actions/resource-session-navigation'

// Fork (FORK.md §19): a row click opens that terminal or chat in its own workspace, like the status-bar popover.

export function canOpenRow(row: MachineResourceRow): boolean {
  return row.kind !== 'other-agents' && row.worktreeId !== null
}

export function openRow(row: MachineResourceRow, target: RuntimeClientTarget): void {
  const worktreeId = row.worktreeId
  if (!canOpenRow(row) || !worktreeId) {
    return
  }
  const executionHostId =
    target.kind === 'environment' ? toRuntimeExecutionHostId(target.environmentId) : undefined
  if (row.kind === 'chat') {
    void openResourceChat(worktreeId, row.id, executionHostId)
    return
  }
  const state = useAppStore.getState()
  const reveal = (id: string): unknown =>
    activateAndRevealWorkspace(id, executionHostId ? { executionHostId } : undefined)
  const tabId = resolveTerminalTabIdForPtyId(state, worktreeId, row.id)
  if (!tabId) {
    // Orphaned or not yet restored: the workspace is still where it lives.
    reveal(worktreeId)
    return
  }
  const leafId = Object.entries(state.terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId ?? {}).find(
    ([, ptyId]) => ptyId === row.id
  )?.[0]
  navigateResourceSessionToTab(tabId, leafId ? makePaneKey(tabId, leafId) : null, {
    tabsByWorktree: state.tabsByWorktree,
    terminalLayoutsByTabId: state.terminalLayoutsByTabId,
    setActiveView: state.setActiveView,
    activateAndRevealWorktree: reveal,
    activateTabAndFocusPane
  })
}
