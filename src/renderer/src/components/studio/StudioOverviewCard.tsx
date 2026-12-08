import React, { useMemo } from 'react'
import {
  Blocks,
  ChevronRight,
  EllipsisVertical,
  ExternalLink,
  FileDiff,
  FileText,
  Gauge,
  LayoutGrid,
  Square,
  SquareTerminal,
  X
} from 'lucide-react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { AccountUsageGauge } from '@/components/status-bar/accounts/AccountUsageGauge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useBackgroundTasksFeed } from '@/components/right-sidebar/background-tasks/use-background-tasks-feed'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SubagentClusterGlyph } from './StudioProjectConversations'
import { openDetachedCompanionHub } from './StudioSidebar'
import { hasPopulatedQuotaWindows, useStudioQuotaRows } from './studio-quota-bars'
import {
  openStudioCliModal,
  toggleStudioDrawer,
  updateStudioUiState,
  useStudioUiSelector
} from './studio-ui-store'
import { toggleStudioWorkspaceTerminal } from './studio-workspace-terminal'

// Fork: dynamic floating right Overview card (disappears when an item/drawer opens and returns when closed).

function openStudioPluginsView(): void {
  updateStudioUiState({ newConversationOpen: false })
  useAppStore.getState().setActiveView('skills')
}

export function StudioOverviewCard(props: {
  activeAgent: TuiAgent
  hiddenByContext?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const overviewOpen = useStudioUiSelector((s) => s.overviewOpen)
  const activeDrawer = useStudioUiSelector((s) => s.activeDrawer)
  const cliModalRequest = useStudioUiSelector((s) => s.cliModalRequest)

  const shouldRender =
    overviewOpen && !props.hiddenByContext && activeDrawer === 'none' && cliModalRequest === null

  const feed = useBackgroundTasksFeed(shouldRender)

  const quota = useStudioQuotaRows({
    agent: props.activeAgent,
    systemDefaultLabel: t('studio.slashModal.activeCliLogin', 'Active CLI account'),
    savedAccountLabel: t('studio.slashModal.savedAccount', 'Saved account')
  })

  const activeAccountLimits = useMemo(() => {
    const explicitActive = quota.primaryRows.find((r) => r.active)
    if (explicitActive) {
      return hasPopulatedQuotaWindows(explicitActive.limits) ? explicitActive.limits : null
    }
    return null
  }, [quota.primaryRows])

  const subagentEntries = useMemo(() => {
    const entries: { id: string; label: string; active: boolean; dispatchId: string | null }[] = []
    for (const item of feed.items) {
      if (item.kind === 'subagent' || item.kind === 'worker') {
        entries.push({
          id: item.id,
          label: item.title,
          active: item.isActive,
          dispatchId: item.canStop ? item.dispatchId : null
        })
      }
      for (const child of item.subagents) {
        entries.push({
          id: `${item.id}:${child.id}`,
          label: child.label,
          active: child.state === 'working' || child.state === 'waiting',
          dispatchId: null
        })
      }
    }
    return entries.slice(0, 8)
  }, [feed.items])

  const shellTasks = useMemo(
    () => feed.items.filter((item) => item.kind === 'shell').slice(0, 6),
    [feed.items]
  )

  if (!shouldRender) {
    return null
  }

  return (
    <aside
      data-studio-overview-card="true"
      aria-label={t('studio.overview.ariaLabel', 'Conversation overview')}
      className="absolute end-3 top-2 z-20 flex max-h-[calc(100%-1rem)] w-[244px] select-none flex-col overflow-hidden rounded-xl border border-studio-card-border bg-popover text-popover-foreground shadow-floating"
    >
      <div className="flex items-center justify-between px-3 pt-2.5 pb-1">
        <span className="text-xs font-medium text-muted-foreground">
          {t('studio.overview.title', 'Overview')}
        </span>

        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.overview.moreOptions', 'Overview options')}
              >
                <EllipsisVertical className="size-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onSelect={() => openDetachedCompanionHub('boards')}>
                <ExternalLink className="size-3.5" />
                <span>{t('studio.overview.openBoards', 'Open Project Boards (Companion)')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openDetachedCompanionHub('ecosystem')}>
                <ExternalLink className="size-3.5" />
                <span>{t('studio.overview.openEcosystem', 'Open OpenClaw & Hermes Hub')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openDetachedCompanionHub('bots')}>
                <ExternalLink className="size-3.5" />
                <span>{t('studio.overview.openBots', 'Open Bots & Rooms')}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => updateStudioUiState({ shellMode: 'workbench' })}>
                <LayoutGrid className="size-3.5" />
                <span>{t('studio.overview.switchWorkbench', 'Switch to Classic Workbench')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('studio.overview.dismiss', 'Hide overview')}
            onClick={() => updateStudioUiState({ overviewOpen: false })}
          >
            <X className="size-3.5 text-muted-foreground" />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-0.5 px-1.5 pb-2">
        <button
          type="button"
          onClick={() => toggleStudioDrawer('review')}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <FileDiff className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{t('studio.overview.review', 'Review')}</span>
        </button>

        <button
          type="button"
          onClick={() => toggleStudioDrawer('files')}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{t('studio.overview.files', 'Files')}</span>
        </button>

        <button
          type="button"
          onClick={() => toggleStudioWorkspaceTerminal()}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{t('studio.overview.terminal', 'Terminal')}</span>
        </button>

        <button
          type="button"
          onClick={() => openStudioCliModal({ kind: 'usage', agent: props.activeAgent })}
          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Gauge className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{t('studio.overview.usage', 'Quota & Usage')}</span>
          </span>
          {activeAccountLimits ? (
            <AccountUsageGauge limits={activeAccountLimits} isFetching={quota.refreshing} />
          ) : null}
        </button>

        <button
          type="button"
          onClick={openStudioPluginsView}
          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <span className="flex items-center gap-2.5">
            <Blocks className="size-3.5 shrink-0 text-muted-foreground" />
            <span>{t('studio.overview.plugins', 'Plugins')}</span>
          </span>
          <ChevronRight className="size-3.5 text-muted-foreground" />
        </button>
      </div>

      {subagentEntries.length > 0 || shellTasks.length > 0 ? (
        <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto">
          {subagentEntries.length > 0 ? (
            <div className="border-t border-studio-card-border px-3 py-2">
              <div className="mb-1 flex items-center gap-2">
                <span className="text-2xs font-medium text-muted-foreground">
                  {t('studio.overview.subagents', 'Subagents')}
                </span>
                <span className="tabular-nums text-2xs text-muted-foreground">
                  {subagentEntries.length}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {subagentEntries.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-2 rounded-md py-0.5 text-xs text-foreground/90"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <SubagentClusterGlyph
                        className={sub.active ? 'text-studio-send-accent' : 'text-muted-foreground'}
                      />
                      <span className="truncate" title={sub.label}>
                        {sub.label}
                      </span>
                    </span>
                    {sub.dispatchId ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t('studio.overview.stopSubagent', 'Stop subagent')}
                        onClick={() => feed.stopWorker(sub.dispatchId!)}
                      >
                        <Square className="size-3 text-muted-foreground" />
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {shellTasks.length > 0 ? (
            <div className="border-t border-studio-card-border px-3 py-2">
              <div className="mb-1 flex items-center gap-2">
                <span className="text-2xs font-medium text-muted-foreground">
                  {t('studio.overview.backgroundTasks', 'Background Tasks')}
                </span>
                <span className="tabular-nums text-2xs text-muted-foreground">
                  {shellTasks.length}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {shellTasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-2 rounded-md py-0.5 text-xs text-foreground/90"
                  >
                    <span className="truncate" title={task.title}>
                      {task.title}
                    </span>
                    <span
                      className={cn(
                        'size-1.5 shrink-0 rounded-full',
                        task.isActive ? 'bg-studio-send-accent' : 'bg-muted-foreground/40'
                      )}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </aside>
  )
}
