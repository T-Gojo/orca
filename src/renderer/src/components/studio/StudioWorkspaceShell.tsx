import React, { useMemo } from 'react'
import {
  ArrowLeft,
  FileDiff,
  PanelLeft,
  PanelRight,
  Sparkles,
  SquareTerminal,
  X
} from 'lucide-react'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { useAppStore } from '@/store/index'
import { StudioAgentHandoverMenu } from './StudioAgentHandoverMenu'
import { StudioContextualDrawer } from './StudioContextualDrawer'
import { StudioNewConversationStage } from './StudioNewConversationStage'
import { StudioOverviewCard } from './StudioOverviewCard'
import { StudioPtyCliConversationView } from './StudioPtyCliConversationView'
import { StudioSidebar } from './StudioSidebar'
import { StudioTopTabStrip } from './StudioTopTabStrip'
import { resolveStudioHostLabel } from './studio-host-groups'
import { isNativeChatCanvasCli } from './studio-cli-launch'
import {
  closeStudioDrawer,
  toggleStudioDrawer,
  updateStudioUiState,
  useStudioUiSelector
} from './studio-ui-store'
import { closeStudioWorkspaceTerminal } from './studio-workspace-terminal'

// Fork: Antigravity-styled 3-column Studio shell hosting all 44 official Orca CLIs.

const RemoveFolderDialog = React.lazy(
  () => import('../sidebar/workspace-actions/deletion/RemoveFolderDialog')
)

const EMPTY_UNIFIED_TABS: readonly Tab[] = []
const EMPTY_TERMINAL_TABS: readonly TerminalTab[] = []

export function StudioWorkspaceShell(props: {
  workbenchSlot: React.ReactNode
  pageSlot: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const sidebarCollapsed = useStudioUiSelector((s) => s.sidebarCollapsed)
  const overviewOpen = useStudioUiSelector((s) => s.overviewOpen)
  const activeDrawer = useStudioUiSelector((s) => s.activeDrawer)
  const newConversationOpen = useStudioUiSelector((s) => s.newConversationOpen)
  const draftAgent = useStudioUiSelector((s) => s.draftAgent)

  const activeView = useAppStore((s) => s.activeView)
  const activeModal = useAppStore((s) => s.activeModal)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const repos = useAppStore((s) => s.repos)
  const runtimeEnvironments = useAppStore((s) => s.runtimeEnvironments)
  const sshTargetLabels = useAppStore((s) => s.sshTargetLabels)

  const unifiedTabs = useAppStore((s) =>
    activeWorktreeId
      ? (s.unifiedTabsByWorktree[activeWorktreeId] ?? EMPTY_UNIFIED_TABS)
      : EMPTY_UNIFIED_TABS
  )
  const terminalTabs = useAppStore((s) =>
    activeWorktreeId
      ? (s.tabsByWorktree[activeWorktreeId] ?? EMPTY_TERMINAL_TABS)
      : EMPTY_TERMINAL_TABS
  )
  const groups = useAppStore((s) =>
    activeWorktreeId ? s.groupsByWorktree[activeWorktreeId] : undefined
  )
  const activeGroupId = useAppStore((s) =>
    activeWorktreeId ? s.activeGroupIdByWorktree[activeWorktreeId] : undefined
  )

  const activeTab = useMemo((): Tab | null => {
    const groupList = groups ?? []
    const focused = groupList.find((g) => g.id === activeGroupId) ?? groupList[0]
    const id = focused?.activeTabId
    return (id ? unifiedTabs.find((tab) => tab.id === id) : null) ?? unifiedTabs[0] ?? null
  }, [activeGroupId, groups, unifiedTabs])

  const activeTerminalTab = useMemo((): TerminalTab | null => {
    if (!activeTab || activeTab.contentType !== 'terminal') {
      return null
    }
    return terminalTabs.find((tTab) => tTab.id === activeTab.entityId) ?? null
  }, [activeTab, terminalTabs])

  const activeRepo = useMemo(() => {
    if (!activeWorktreeId) {
      return null
    }
    return repos.find((r) => activeWorktreeId.startsWith(`${r.id}::`)) ?? null
  }, [activeWorktreeId, repos])

  const activeRepoHostLabel = useMemo(() => {
    if (!activeRepo) {
      return null
    }
    const hostId = getRepoExecutionHostId(activeRepo)
    if (hostId === LOCAL_EXECUTION_HOST_ID) {
      return null
    }
    return resolveStudioHostLabel({
      hostId,
      runtimeEnvironments,
      sshTargetLabels,
      localLabel: translateLocalExecutionHostLabel(undefined, t)
    }).label
  }, [activeRepo, runtimeEnvironments, sshTargetLabels, t])

  const focusedGroupId = useMemo(() => {
    const groupList = groups ?? []
    return (groupList.find((g) => g.id === activeGroupId) ?? groupList[0])?.id
  }, [activeGroupId, groups])

  const resolvedCliAgent = useMemo(() => {
    if (!activeTab) {
      return null
    }
    if (isStructuredTab(activeTab) && isTuiAgent(activeTab.agentSessionAgent)) {
      return activeTab.agentSessionAgent
    }
    const launchAgent = activeTerminalTab?.launchAgent
    return launchAgent && isTuiAgent(launchAgent) ? launchAgent : null
  }, [activeTab, activeTerminalTab])

  const conversationTitle =
    activeTab?.customLabel?.trim() ||
    activeTab?.generatedLabel?.trim() ||
    activeTab?.aiVaultTitle?.title?.trim() ||
    activeTab?.label?.trim() ||
    t('studio.header.newConversation', 'New Conversation')

  const isDedicatedPage = activeView !== 'terminal'
  const showNewConversationStage =
    !isDedicatedPage && (newConversationOpen || !activeWorktreeId || !activeTab)

  const usePtyBridgeCanvas =
    !isDedicatedPage &&
    !showNewConversationStage &&
    activeDrawer !== 'terminal' &&
    activeTab?.contentType === 'terminal' &&
    resolvedCliAgent !== null &&
    !isNativeChatCanvasCli(resolvedCliAgent)

  const showNativeWorkbenchInCenter =
    !isDedicatedPage && !showNewConversationStage && !usePtyBridgeCanvas

  const isMacDesktop = getRendererAppPlatform() === 'darwin' && !isPairedWebClientWindow()

  return (
    <div
      data-studio-shell="true"
      className="flex flex-1 min-h-0 min-w-0 flex-row overflow-hidden bg-studio-canvas text-foreground"
    >
      <StudioSidebar />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className={cn(
            'studio-drag-region flex h-11 shrink-0 items-center justify-between gap-3 px-4',
            sidebarCollapsed && isMacDesktop && 'ps-[86px]'
          )}
          style={{ paddingInlineEnd: 'calc(var(--window-controls-width, 0px) + 12px)' }}
        >
          <div className="studio-no-drag flex min-w-0 items-center gap-2">
            {sidebarCollapsed ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.sidebar.expand', 'Expand sidebar')}
                onClick={() => updateStudioUiState({ sidebarCollapsed: false })}
              >
                <PanelLeft className="size-4 text-muted-foreground" />
              </Button>
            ) : null}

            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              {activeRepoHostLabel ? (
                <span className="shrink-0 rounded-full border border-studio-card-border bg-studio-card px-2 py-0.5 text-3xs font-medium text-muted-foreground">
                  {activeRepoHostLabel}
                </span>
              ) : null}
              {activeRepo ? (
                <>
                  <span className="truncate text-muted-foreground">{activeRepo.displayName}</span>
                  <span className="text-muted-foreground/50">/</span>
                </>
              ) : null}
              <span className="truncate font-medium text-foreground">
                {isDedicatedPage
                  ? activeView === 'settings'
                    ? t('studio.header.settings', 'Settings')
                    : activeView === 'skills'
                      ? t('studio.header.plugins', 'Plugins')
                      : activeView === 'automations'
                        ? t('studio.header.automations', 'Automations')
                        : conversationTitle
                  : showNewConversationStage
                    ? t('studio.header.newConversation', 'New Conversation')
                    : conversationTitle}
              </span>

              {!isDedicatedPage && !showNewConversationStage && resolvedCliAgent ? (
                <StudioAgentHandoverMenu
                  currentAgent={resolvedCliAgent}
                  worktreeId={activeWorktreeId}
                />
              ) : null}
            </div>
          </div>

          <div className="studio-no-drag flex shrink-0 items-center gap-1.5">
            <div
              data-studio-mode-switch="true"
              className="flex items-center rounded-md border border-studio-card-border bg-studio-sidebar p-0.5"
            >
              <button
                type="button"
                aria-pressed="true"
                className="studio-no-drag flex items-center gap-1 rounded-sm bg-studio-card px-2 py-0.5 text-2xs font-medium text-foreground shadow-xs"
              >
                <Sparkles className="size-3 text-studio-send-accent" />
                <span>{t('studio.mode.studio', 'Studio')}</span>
              </button>
              <button
                type="button"
                aria-pressed="false"
                data-studio-switch-terminal="true"
                onClick={() => updateStudioUiState({ shellMode: 'workbench' })}
                className="studio-no-drag flex items-center gap-1 rounded-sm px-2 py-0.5 text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <SquareTerminal className="size-3" />
                <span>{t('studio.mode.terminal', 'Terminal')}</span>
              </button>
            </div>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('studio.overview.review', 'Review')}
                  onClick={() => toggleStudioDrawer('review')}
                >
                  <FileDiff
                    className={cn(
                      'size-4',
                      activeDrawer === 'review' ? 'text-foreground' : 'text-muted-foreground'
                    )}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t('studio.overview.review', 'Review')}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  data-studio-overview-toggle="true"
                  aria-label={t('studio.overview.toggle', 'Toggle Overview')}
                  onClick={() => {
                    if (activeDrawer !== 'none') {
                      if (activeDrawer === 'terminal') {
                        closeStudioWorkspaceTerminal()
                      } else {
                        closeStudioDrawer()
                      }
                      updateStudioUiState({ overviewOpen: true })
                      return
                    }
                    updateStudioUiState({ overviewOpen: !overviewOpen })
                  }}
                >
                  <PanelRight
                    className={cn(
                      'size-4',
                      overviewOpen && activeDrawer === 'none'
                        ? 'text-foreground'
                        : 'text-muted-foreground'
                    )}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t('studio.overview.toggle', 'Toggle Overview')}
              </TooltipContent>
            </Tooltip>
          </div>
        </header>

        {!isDedicatedPage && activeWorktreeId ? (
          <StudioTopTabStrip
            worktreeId={activeWorktreeId}
            tabs={unifiedTabs}
            terminalTabs={terminalTabs}
            activeTabId={activeTab?.id ?? null}
            focusedGroupId={focusedGroupId}
            newConversationOpen={showNewConversationStage}
          />
        ) : null}

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {showNewConversationStage ? <StudioNewConversationStage /> : null}

            {usePtyBridgeCanvas && resolvedCliAgent ? (
              <StudioPtyCliConversationView
                key={activeTerminalTab?.ptyId ?? activeTab?.id ?? 'pty-bridge'}
                ptyId={activeTerminalTab?.ptyId ?? null}
                agent={resolvedCliAgent}
                tabTitle={conversationTitle}
              />
            ) : null}

            {/* Keep TerminalWorkbenchContainer mounted so structured sessions and background PTYs never lose state. */}
            <div
              className={cn(
                'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
                !showNativeWorkbenchInCenter && 'hidden'
              )}
            >
              {activeDrawer === 'terminal' ? (
                <div className="flex h-8 shrink-0 items-center justify-between border-b border-studio-sidebar-border bg-studio-sidebar px-3">
                  <span className="flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('studio.drawer.backToOverview', 'Back to Overview')}
                      onClick={() => closeStudioWorkspaceTerminal()}
                    >
                      <ArrowLeft className="size-3.5 text-muted-foreground" />
                    </Button>
                    <Sparkles className="size-3 text-studio-send-accent" />
                    <span>{t('studio.terminalDrawer.header', 'Live Workspace Terminal')}</span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('studio.terminalDrawer.close', 'Close terminal view')}
                    onClick={() => closeStudioWorkspaceTerminal()}
                  >
                    <X className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ) : null}
              {props.workbenchSlot}
            </div>

            {isDedicatedPage ? (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                {props.pageSlot}
              </div>
            ) : null}

            <StudioOverviewCard
              activeAgent={resolvedCliAgent ?? draftAgent}
              hiddenByContext={isDedicatedPage || showNewConversationStage}
            />
          </main>

          <StudioContextualDrawer />
        </div>
      </div>
      {activeModal === 'confirm-remove-folder' ? (
        <React.Suspense fallback={null}>
          <RemoveFolderDialog />
        </React.Suspense>
      ) : null}
    </div>
  )
}
