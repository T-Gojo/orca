import React from 'react'
import { FileText, Globe, Loader2, Plus, Sparkles, SquareTerminal, X } from 'lucide-react'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { activateStudioConversation } from './studio-cli-launch'
import { SubagentClusterGlyph } from './StudioProjectConversations'
import { useStudioTabLiveStatus } from './StudioSidebarMenus'
import { openStudioNewConversation, updateStudioUiState } from './studio-ui-store'

// Fork: persistent top tab strip for Studio workspaces so open tabs remain visible and new tabs can be added cleanly.

function closeStudioTab(tabId: string): void {
  useAppStore.getState().closeUnifiedTab(tabId, { recordInteraction: true })
}

function openNewWorkspaceShellTab(groupId: string | undefined): void {
  const store = useAppStore.getState()
  store.setActiveView('terminal')
  updateStudioUiState({
    newConversationOpen: false,
    activeDrawer: 'none',
    terminalReturnTarget: null
  })
  const worktreeId = store.activeWorktreeId
  if (!worktreeId) {
    return
  }
  const targetGroupId =
    groupId ??
    store.activeGroupIdByWorktree[worktreeId] ??
    store.groupsByWorktree[worktreeId]?.[0]?.id
  if (targetGroupId) {
    void store.openNewTerminalTabInActiveWorkspace(targetGroupId)
  }
}

function resolveTabTitle(tab: Tab, fallback: string): string {
  return (
    tab.customLabel?.trim() ||
    tab.generatedLabel?.trim() ||
    tab.aiVaultTitle?.title?.trim() ||
    tab.label?.trim() ||
    fallback
  )
}

function StudioTabPill(props: {
  worktreeId: string
  tab: Tab
  terminalTab: TerminalTab | null
  active: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const status = useStudioTabLiveStatus(props.tab)
  const title = resolveTabTitle(props.tab, t('studio.tabs.untitled', 'Session'))

  const cliAgent =
    isStructuredTab(props.tab) && isTuiAgent(props.tab.agentSessionAgent)
      ? props.tab.agentSessionAgent
      : props.terminalTab?.launchAgent && isTuiAgent(props.terminalTab.launchAgent)
        ? props.terminalTab.launchAgent
        : null

  return (
    <div
      data-studio-tab-id={props.tab.id}
      data-studio-tab-active={props.active ? 'true' : undefined}
      className={cn(
        'group/studio-tab flex h-7 max-w-44 shrink-0 items-center gap-1 rounded-md border px-2 text-xs transition-colors',
        props.active
          ? 'border-studio-card-border bg-studio-card font-medium text-foreground shadow-xs'
          : 'border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground'
      )}
    >
      <button
        type="button"
        onClick={() => activateStudioConversation(props.worktreeId, props.tab)}
        title={title}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus:outline-none"
      >
        {status === 'working' ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />
        ) : status === 'working-subagents' ? (
          <SubagentClusterGlyph className="text-foreground" />
        ) : status === 'waiting' ? (
          <span className="size-1.5 shrink-0 rounded-full bg-status-warning" aria-hidden="true" />
        ) : cliAgent ? (
          <AgentIcon agent={cliAgent} size={13} className="shrink-0" />
        ) : props.tab.contentType === 'editor' ? (
          <FileText className="size-3 shrink-0 text-muted-foreground" />
        ) : props.tab.contentType === 'browser' ? (
          <Globe className="size-3 shrink-0 text-muted-foreground" />
        ) : (
          <SquareTerminal className="size-3 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{title}</span>
      </button>

      <button
        type="button"
        aria-label={t('studio.tabs.closeTab', 'Close {{title}}', { title })}
        onClick={(event) => {
          event.stopPropagation()
          closeStudioTab(props.tab.id)
        }}
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground',
          props.active
            ? 'opacity-70 hover:opacity-100'
            : 'opacity-0 group-hover/studio-tab:opacity-100'
        )}
      >
        <X className="size-3" />
      </button>
    </div>
  )
}

export function StudioTopTabStrip(props: {
  worktreeId: string
  tabs: readonly Tab[]
  terminalTabs: readonly TerminalTab[]
  activeTabId: string | null
  focusedGroupId: string | undefined
  newConversationOpen: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const terminalById = new Map(props.terminalTabs.map((entry) => [entry.id, entry]))

  return (
    <div
      data-studio-tab-strip="true"
      className="flex h-9 shrink-0 items-center gap-1 border-b border-studio-sidebar-border bg-studio-sidebar/50 px-3"
    >
      <div className="scrollbar-sleek flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
        {props.tabs.map((tab) => (
          <StudioTabPill
            key={tab.id}
            worktreeId={props.worktreeId}
            tab={tab}
            terminalTab={
              tab.contentType === 'terminal' ? (terminalById.get(tab.entityId) ?? null) : null
            }
            active={!props.newConversationOpen && tab.id === props.activeTabId}
          />
        ))}

        {props.newConversationOpen ? (
          <div
            data-studio-tab-new="true"
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-studio-card-border bg-studio-card px-2 text-xs font-medium text-foreground shadow-xs"
          >
            <Sparkles className="size-3 shrink-0 text-studio-send-accent" />
            <span>{t('studio.tabs.newTab', 'New Session')}</span>
            {props.tabs.length > 0 ? (
              <button
                type="button"
                aria-label={t('studio.tabs.dismissNewTab', 'Close new session tab')}
                onClick={() => updateStudioUiState({ newConversationOpen: false })}
                className="flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-studio-add-tab="true"
              aria-label={t('studio.tabs.addSession', 'New session tab')}
              onClick={() => openStudioNewConversation(props.worktreeId)}
            >
              <Plus className="size-3.5 text-muted-foreground" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {t('studio.tabs.addSession', 'New session tab')}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-studio-add-terminal-tab="true"
              aria-label={t('studio.tabs.addTerminal', 'New terminal tab')}
              onClick={() => openNewWorkspaceShellTab(props.focusedGroupId)}
            >
              <SquareTerminal className="size-3.5 text-muted-foreground" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {t('studio.tabs.addTerminal', 'New terminal tab')}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
