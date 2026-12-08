import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { useAppStore } from '@/store/index'
import { activateStudioConversation, resolveDefaultStudioWorktreeId } from './studio-cli-launch'
import { closeStudioDrawer, getStudioUiState, updateStudioUiState } from './studio-ui-store'

// Fork: opens or reuses a live workspace terminal from Studio Overview and restores the active chat on close.

export function closeStudioWorkspaceTerminal(): void {
  const returnTarget = getStudioUiState().terminalReturnTarget
  closeStudioDrawer()
  if (!returnTarget) {
    return
  }
  const store = useAppStore.getState()
  const unifiedTabs = store.unifiedTabsByWorktree[returnTarget.worktreeId] ?? []
  const previousTab = unifiedTabs.find((t) => t.id === returnTarget.tabId)
  if (previousTab) {
    activateStudioConversation(returnTarget.worktreeId, previousTab)
  }
}

export function toggleStudioWorkspaceTerminal(): void {
  const ui = getStudioUiState()
  if (ui.activeDrawer === 'terminal') {
    closeStudioWorkspaceTerminal()
    return
  }
  const store = useAppStore.getState()
  const worktreeId = store.activeWorktreeId ?? resolveDefaultStudioWorktreeId()
  if (!worktreeId) {
    return
  }
  if (store.activeView !== 'terminal') {
    store.setActiveView('terminal')
  }
  if (store.activeWorktreeId !== worktreeId) {
    activateAndRevealWorktree(worktreeId)
  }
  const unifiedTabs = store.unifiedTabsByWorktree[worktreeId] ?? []
  const groups = store.groupsByWorktree[worktreeId] ?? []
  const activeGroupId = store.activeGroupIdByWorktree[worktreeId] ?? groups[0]?.id ?? ''
  const focusedGroup = groups.find((g) => g.id === activeGroupId) ?? groups[0]
  const currentTab =
    (focusedGroup?.activeTabId
      ? unifiedTabs.find((t) => t.id === focusedGroup.activeTabId)
      : null) ??
    unifiedTabs[0] ??
    null

  const terminalTabs = store.tabsByWorktree[worktreeId] ?? []
  const currentTerm =
    currentTab?.contentType === 'terminal'
      ? terminalTabs.find((t) => t.id === currentTab.entityId)
      : null

  if (currentTab && currentTerm?.launchAgent) {
    updateStudioUiState({
      newConversationOpen: false,
      activeDrawer: 'terminal',
      terminalReturnTarget: null
    })
    return
  }

  const returnTarget =
    currentTab && isStructuredTab(currentTab) ? { worktreeId, tabId: currentTab.id } : null

  const existingPlainShellTab = unifiedTabs.find((t) => {
    if (t.contentType !== 'terminal') {
      return false
    }
    const term = terminalTabs.find((cand) => cand.id === t.entityId)
    return Boolean(term && !term.launchAgent)
  })

  updateStudioUiState({
    newConversationOpen: false,
    activeDrawer: 'terminal',
    terminalReturnTarget: returnTarget
  })

  if (existingPlainShellTab) {
    store.focusGroup(worktreeId, existingPlainShellTab.groupId)
    store.activateTab(existingPlainShellTab.id, { worktreeId })
    store.setActiveTab(existingPlainShellTab.entityId)
    store.setActiveTabType('terminal', worktreeId)
    activateTerminalTabOnOwner(worktreeId, existingPlainShellTab.entityId, null)
    return
  }

  void store.openNewTerminalTabInActiveWorkspace(activeGroupId)
}
