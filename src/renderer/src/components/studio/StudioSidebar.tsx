import React, { useMemo } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Blocks,
  Clock,
  ExternalLink,
  FolderPlus,
  Laptop,
  PanelLeft,
  Plus,
  Search,
  Settings,
  SlidersHorizontal
} from 'lucide-react'
import type { CompanionHubSection } from '../../../../shared/ui-chrome/companion-route'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import {
  canGoBackWorktreeHistory,
  canGoForwardWorktreeHistory
} from '@/store/slices/ui/workspace-navigation-history'
import { useAppStore } from '@/store/index'
import { StudioProjectSection } from './StudioProjectConversations'
import { StudioRemoteHostSection } from './StudioRemoteHostSection'
import { partitionStudioReposByHost } from './studio-host-groups'
import {
  openStudioNewConversation,
  updateStudioUiState,
  useStudioUiSelector
} from './studio-ui-store'

// Fork: Antigravity-styled 248px left sidebar (New Conversation, Automations, Plugins, Projects, Conversations, Settings).

export function openDetachedCompanionHub(section: CompanionHubSection = 'boards'): void {
  if (window.api?.companionHub?.openWindow) {
    void window.api.companionHub.openWindow(section)
    return
  }
  const url = new URL(window.location.href)
  url.searchParams.set('app', 'companion')
  url.searchParams.set('section', section)
  window.location.assign(url.toString())
}

export function StudioSidebar(): React.JSX.Element | null {
  const t = useTranslate()
  const collapsed = useStudioUiSelector((s) => s.sidebarCollapsed)
  const newConversationOpen = useStudioUiSelector((s) => s.newConversationOpen)
  const filterOpen = useStudioUiSelector((s) => s.projectFilterOpen)
  const filterQuery = useStudioUiSelector((s) => s.projectFilterQuery)

  const repos = useAppStore((s) => s.repos)
  const runtimeEnvironments = useAppStore((s) => s.runtimeEnvironments)
  const sshTargetLabels = useAppStore((s) => s.sshTargetLabels)
  const activeView = useAppStore((s) => s.activeView)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const canNavBack = useAppStore(canGoBackWorktreeHistory)
  const canNavForward = useAppStore(canGoForwardWorktreeHistory)

  const localHostLabel = translateLocalExecutionHostLabel(undefined, t)
  const hostPartition = useMemo(
    () =>
      partitionStudioReposByHost({
        repos,
        runtimeEnvironments,
        sshTargetLabels,
        localLabel: localHostLabel
      }),
    [localHostLabel, repos, runtimeEnvironments, sshTargetLabels]
  )

  if (collapsed) {
    return null
  }

  const isMacDesktop = getRendererAppPlatform() === 'darwin' && !isPairedWebClientWindow()
  const { localGitProjects, localFolderConversations, remoteSections } = hostPartition
  const activeTerminalWorktreeId = activeView === 'terminal' ? activeWorktreeId : null

  return (
    <aside
      aria-label={t('studio.sidebar.ariaLabel', 'Conversations and projects')}
      className="flex h-full w-[248px] shrink-0 select-none flex-col border-e border-studio-sidebar-border bg-studio-sidebar text-foreground"
    >
      <div
        className={cn(
          'studio-drag-region flex h-11 shrink-0 items-center justify-between px-2.5',
          isMacDesktop && 'ps-[78px]'
        )}
      >
        <div className="studio-no-drag flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.sidebar.collapse', 'Collapse sidebar')}
                onClick={() => updateStudioUiState({ sidebarCollapsed: true })}
              >
                <PanelLeft className="size-4 text-muted-foreground" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {t('studio.sidebar.collapse', 'Collapse sidebar')}
            </TooltipContent>
          </Tooltip>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!canNavBack}
            aria-label={t('studio.sidebar.back', 'Previous conversation')}
            onClick={() => useAppStore.getState().goBackWorktree()}
          >
            <ArrowLeft className="size-3.5 text-muted-foreground" />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!canNavForward}
            aria-label={t('studio.sidebar.forward', 'Next conversation')}
            onClick={() => useAppStore.getState().goForwardWorktree()}
          >
            <ArrowRight className="size-3.5 text-muted-foreground" />
          </Button>
        </div>

        <div className="studio-no-drag flex items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.sidebar.search', 'Search conversations')}
                onClick={() => useAppStore.getState().openModal('worktree-palette')}
              >
                <Search className="size-3.5 text-muted-foreground" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {t('studio.sidebar.search', 'Search conversations')}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="flex flex-col gap-1 px-2.5 pb-2">
        <button
          type="button"
          onClick={() => {
            useAppStore.getState().setActiveView('terminal')
            openStudioNewConversation()
          }}
          className="flex w-full items-center gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
        >
          <Plus className="size-3.5 text-muted-foreground" />
          <span>{t('studio.sidebar.newConversation', 'New Conversation')}</span>
        </button>

        <div className="mt-1 flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => {
              updateStudioUiState({ newConversationOpen: false })
              useAppStore.getState().setActiveView('automations')
            }}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs transition-colors',
              activeView === 'automations'
                ? 'bg-studio-pill-active font-medium text-foreground'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
            )}
          >
            <Clock className="size-3.5 shrink-0" />
            <span>{t('studio.sidebar.automations', 'Automations')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              updateStudioUiState({ newConversationOpen: false })
              useAppStore.getState().setActiveView('skills')
            }}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs transition-colors',
              activeView === 'skills'
                ? 'bg-studio-pill-active font-medium text-foreground'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
            )}
          >
            <Blocks className="size-3.5 shrink-0" />
            <span>{t('studio.sidebar.plugins', 'Plugins')}</span>
          </button>
        </div>
      </div>

      <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-2">
        <div data-studio-local-host-section="true" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between px-2">
              <span className="flex min-w-0 items-center gap-1.5 text-2xs font-medium text-muted-foreground">
                <Laptop className="size-3 shrink-0" />
                <span className="truncate">{localHostLabel}</span>
              </span>
              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('studio.sidebar.addProject', 'Add project')}
                  onClick={() => useAppStore.getState().openModal('add-repo')}
                >
                  <FolderPlus className="size-3.5 text-muted-foreground" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('studio.sidebar.filterProjects', 'Filter projects')}
                  onClick={() =>
                    updateStudioUiState({
                      projectFilterOpen: !filterOpen,
                      ...(filterOpen ? { projectFilterQuery: '' } : {})
                    })
                  }
                >
                  <SlidersHorizontal className="size-3.5 text-muted-foreground" />
                </Button>
              </div>
            </div>

            {filterOpen ? (
              <div className="px-1 pb-1">
                <input
                  value={filterQuery}
                  onChange={(e) => updateStudioUiState({ projectFilterQuery: e.target.value })}
                  placeholder={t('studio.sidebar.filterPlaceholder', 'Filter projects…')}
                  className="w-full rounded-md border border-border bg-input/40 px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>
            ) : null}

            {localGitProjects.length === 0 ? (
              <button
                type="button"
                onClick={() => useAppStore.getState().openModal('add-repo')}
                className="rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              >
                {t('studio.sidebar.openFirstProject', '+ Add a project folder')}
              </button>
            ) : (
              localGitProjects.map((repo) => (
                <StudioProjectSection
                  key={repo.id}
                  repo={repo}
                  filterQuery={filterQuery}
                  activeWorktreeId={activeTerminalWorktreeId}
                  newConversationOpen={newConversationOpen}
                />
              ))
            )}
          </div>

          {localFolderConversations.length > 0 ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-2">
                <span className="text-2xs font-medium text-muted-foreground">
                  {t('studio.sidebar.conversations', 'Conversations')}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('studio.sidebar.newStandaloneConversation', 'New conversation')}
                  onClick={() => {
                    useAppStore.getState().setActiveView('terminal')
                    openStudioNewConversation()
                  }}
                >
                  <Plus className="size-3.5 text-muted-foreground" />
                </Button>
              </div>

              {localFolderConversations.map((repo) => (
                <StudioProjectSection
                  key={repo.id}
                  repo={repo}
                  filterQuery={filterQuery}
                  activeWorktreeId={activeTerminalWorktreeId}
                  newConversationOpen={newConversationOpen}
                />
              ))}
            </div>
          ) : null}
        </div>

        {remoteSections.length > 0 ? (
          <div
            data-studio-remote-hosts-section="true"
            className="flex flex-col gap-2 border-t border-studio-sidebar-border pt-3"
          >
            <div className="flex items-center justify-between px-2">
              <span className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
                {t('studio.sidebar.connectedMachines', 'Connected Machines')}
              </span>
              <span className="text-3xs text-muted-foreground">{remoteSections.length}</span>
            </div>

            {remoteSections.map((group) => (
              <StudioRemoteHostSection
                key={group.hostId}
                group={group}
                filterQuery={filterQuery}
                activeWorktreeId={activeTerminalWorktreeId}
                newConversationOpen={newConversationOpen}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-studio-sidebar-border px-2.5 py-2">
        <button
          type="button"
          onClick={() => {
            updateStudioUiState({ newConversationOpen: false })
            useAppStore.getState().setActiveView('settings')
          }}
          className={cn(
            'flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
            activeView === 'settings'
              ? 'bg-studio-pill-active font-medium text-foreground'
              : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
          )}
        >
          <Settings className="size-3.5" />
          <span>{t('studio.sidebar.settings', 'Settings')}</span>
        </button>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => openDetachedCompanionHub('boards')}
              aria-label={t(
                'studio.sidebar.openCompanion',
                'Open Companion Hub (Boards, Hermes & OpenClaw)'
              )}
              className="flex items-center gap-1 rounded-md px-2 py-1.5 text-2xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <span>{t('studio.sidebar.companionShort', 'Hub')}</span>
              <ExternalLink className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {t(
              'studio.sidebar.companionTooltip',
              'Open detached Companion app (Boards, OpenClaw & Hermes, Bots, Vault)'
            )}
          </TooltipContent>
        </Tooltip>
      </div>
    </aside>
  )
}
