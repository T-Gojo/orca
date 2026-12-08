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
  SquareTerminal
} from 'lucide-react'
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
import {
  openStudioCliModal,
  toggleStudioDrawer,
  updateStudioUiState,
  useStudioUiSelector,
  type StudioDrawerId
} from './studio-ui-store'

// Fork: Antigravity-styled floating right Overview card (Review, Files, Terminal, Plugins, Subagents, Background Tasks).

export function StudioOverviewCard(): React.JSX.Element | null {
  const t = useTranslate()
  const overviewOpen = useStudioUiSelector((s) => s.overviewOpen)
  const activeDrawer = useStudioUiSelector((s) => s.activeDrawer)
  const draftAgent = useStudioUiSelector((s) => s.draftAgent)
  const activeView = useAppStore((s) => s.activeView)

  const feed = useBackgroundTasksFeed(overviewOpen)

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

  if (!overviewOpen) {
    return null
  }

  const navRow = (args: {
    id: Exclude<StudioDrawerId, 'none'>
    label: string
    icon: React.ComponentType<{ className?: string }>
  }): React.JSX.Element => {
    const Icon = args.icon
    const isActive = activeDrawer === args.id
    return (
      <button
        type="button"
        onClick={() => toggleStudioDrawer(args.id)}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
          isActive
            ? 'bg-studio-pill-active font-medium text-foreground'
            : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground'
        )}
      >
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{args.label}</span>
      </button>
    )
  }

  return (
    <aside
      aria-label={t('studio.overview.ariaLabel', 'Conversation overview')}
      className="m-3 flex max-h-[calc(100%-1.5rem)] w-[264px] shrink-0 select-none flex-col self-start overflow-hidden rounded-xl border border-studio-card-border bg-studio-card shadow-xs"
    >
      <div className="flex items-center justify-between px-3.5 pt-3 pb-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          {t('studio.overview.title', 'Overview')}
        </span>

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
      </div>

      <div className="flex flex-col gap-0.5 px-2 pb-2">
        {navRow({
          id: 'review',
          label: t('studio.overview.review', 'Review'),
          icon: FileDiff
        })}
        {navRow({
          id: 'files',
          label: t('studio.overview.files', 'Files'),
          icon: FileText
        })}
        {navRow({
          id: 'terminal',
          label: t('studio.overview.terminal', 'Terminal'),
          icon: SquareTerminal
        })}
        <button
          type="button"
          onClick={() => openStudioCliModal({ kind: 'usage', agent: draftAgent })}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <Gauge className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{t('studio.overview.usage', 'Quota & Usage')}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            updateStudioUiState({ newConversationOpen: false })
            useAppStore.getState().setActiveView('skills')
          }}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
            activeView === 'skills'
              ? 'bg-studio-pill-active font-medium text-foreground'
              : 'text-foreground/85 hover:bg-accent/60 hover:text-foreground'
          )}
        >
          <span className="flex items-center gap-2.5">
            <Blocks className="size-3.5 shrink-0 text-muted-foreground" />
            <span>{t('studio.overview.plugins', 'Plugins')}</span>
          </span>
          <ChevronRight className="size-3.5 text-muted-foreground" />
        </button>
      </div>

      <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="border-t border-studio-card-border px-3.5 py-2.5">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-2xs font-medium text-muted-foreground">
              {t('studio.overview.subagents', 'Subagents')}
            </span>
            <span className="tabular-nums text-2xs text-muted-foreground">
              {subagentEntries.length}
            </span>
          </div>
          {subagentEntries.length === 0 ? (
            <p className="text-2xs text-muted-foreground/70">
              {t('studio.overview.noSubagents', 'No active subagents')}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {subagentEntries.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between gap-2 rounded-md py-1 text-xs text-foreground/90"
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
          )}
        </div>

        <div className="border-t border-studio-card-border px-3.5 py-2.5">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-2xs font-medium text-muted-foreground">
              {t('studio.overview.backgroundTasks', 'Background Tasks')}
            </span>
            <span className="tabular-nums text-2xs text-muted-foreground">{shellTasks.length}</span>
          </div>
          {shellTasks.length === 0 ? (
            <p className="text-2xs text-muted-foreground/70">
              {t('studio.overview.noBackgroundTasks', 'No running tasks')}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {shellTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-md py-1 text-xs text-foreground/90"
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
          )}
        </div>
      </div>
    </aside>
  )
}
