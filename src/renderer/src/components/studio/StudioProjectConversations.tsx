import React, { useMemo } from 'react'
import { Folder, FolderOpen, Plus } from 'lucide-react'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { activateStudioConversation } from './studio-cli-launch'
import {
  openStudioNewConversation,
  toggleStudioProjectCollapsed,
  useStudioUiSelector
} from './studio-ui-store'

// Fork: O(1) scoped per-project & per-worktree conversation tree rows matching Antigravity's sidebar.

const EMPTY_WORKTREES: readonly Worktree[] = []
const EMPTY_TABS: readonly Tab[] = []

function formatCompactRelativeAge(timestampMs: number): string {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000))
  if (elapsedSeconds < 60) {
    return 'now'
  }
  const minutes = Math.floor(elapsedSeconds / 60)
  if (minutes < 60) {
    return `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return `${hours}h`
  }
  const days = Math.floor(hours / 24)
  return `${days}d`
}

export function SubagentClusterGlyph(props: { className?: string }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-hidden="true"
      className={cn('size-3 shrink-0', props.className)}
    >
      <circle cx="3.5" cy="3.5" r="1.25" />
      <circle cx="8.5" cy="3.5" r="1.25" />
      <circle cx="3.5" cy="8.5" r="1.25" />
      <circle cx="8.5" cy="8.5" r="1.25" />
    </svg>
  )
}

function resolveConversationLabel(tab: Tab, worktreeBranch: string): string {
  const raw =
    tab.customLabel?.trim() ||
    tab.generatedLabel?.trim() ||
    tab.aiVaultTitle?.title?.trim() ||
    tab.label?.trim() ||
    worktreeBranch
  return raw || 'New Conversation'
}

function WorktreeConversationItems(props: {
  worktree: Worktree
  activeWorktreeId: string | null
  newConversationOpen: boolean
}): React.JSX.Element | null {
  const unifiedTabs = useAppStore((s) => s.unifiedTabsByWorktree[props.worktree.id] ?? EMPTY_TABS)
  const groups = useAppStore((s) => s.groupsByWorktree[props.worktree.id])
  const activeGroupId = useAppStore((s) => s.activeGroupIdByWorktree[props.worktree.id])

  const activeTabId = useMemo(() => {
    const groupList = groups ?? []
    const focused = groupList.find((g) => g.id === activeGroupId) ?? groupList[0]
    return focused?.activeTabId ?? unifiedTabs[0]?.id ?? null
  }, [activeGroupId, groups, unifiedTabs])

  const conversationTabs = useMemo(
    () =>
      unifiedTabs
        .filter((tab) => tab.contentType === 'agent-session' || tab.contentType === 'terminal')
        .toSorted((a, b) => (b.lastFocusedAt ?? b.createdAt) - (a.lastFocusedAt ?? a.createdAt)),
    [unifiedTabs]
  )

  if (conversationTabs.length === 0) {
    return null
  }

  return (
    <>
      {conversationTabs.map((tab) => {
        const isCurrent =
          !props.newConversationOpen &&
          props.activeWorktreeId === props.worktree.id &&
          activeTabId === tab.id
        const title = resolveConversationLabel(tab, props.worktree.branch)
        const age = formatCompactRelativeAge(tab.lastFocusedAt ?? tab.createdAt)
        const structured = isStructuredTab(tab)
        return (
          <button
            key={tab.id}
            type="button"
            data-current={isCurrent || undefined}
            onClick={() => activateStudioConversation(props.worktree.id, tab)}
            title={title}
            className={cn(
              'group flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
              isCurrent
                ? 'bg-studio-pill-active font-medium text-foreground'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
            )}
          >
            <span className="truncate">{title}</span>
            <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-2xs text-muted-foreground">
              {isCurrent && structured ? (
                <SubagentClusterGlyph className="text-foreground/80" />
              ) : (
                <span>{age}</span>
              )}
            </span>
          </button>
        )
      })}
    </>
  )
}

export function StudioProjectSection(props: {
  repo: Repo
  filterQuery: string
  activeWorktreeId: string | null
  newConversationOpen: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const worktrees = useAppStore((s) => selectWorktreesByRepo(s)[props.repo.id] ?? EMPTY_WORKTREES)
  const collapsed = useStudioUiSelector((s) => Boolean(s.collapsedProjectIds[props.repo.id]))

  const query = props.filterQuery.trim().toLowerCase()
  if (query && !props.repo.displayName.toLowerCase().includes(query)) {
    return null
  }

  const primaryWorktreeId = worktrees[0]?.id ?? null

  return (
    <div className="flex flex-col gap-0.5">
      <div className="group flex items-center justify-between rounded-md px-2 py-1 hover:bg-accent/50">
        <button
          type="button"
          onClick={() => toggleStudioProjectCollapsed(props.repo.id)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-muted-foreground group-hover:text-foreground"
        >
          {collapsed ? (
            <Folder className="size-3.5 shrink-0" />
          ) : (
            <FolderOpen className="size-3.5 shrink-0" />
          )}
          <span className="truncate">{props.repo.displayName}</span>
        </button>
        {primaryWorktreeId ? (
          <button
            type="button"
            aria-label={t('studio.sidebar.newInProject', 'New conversation in {{project}}', {
              project: props.repo.displayName
            })}
            onClick={() => openStudioNewConversation(primaryWorktreeId)}
            className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100"
          >
            <Plus className="size-3.5" />
          </button>
        ) : null}
      </div>

      {!collapsed && worktrees.length > 0 ? (
        <div className="flex flex-col gap-0.5 ps-3">
          {worktrees.map((wt) => (
            <WorktreeConversationItems
              key={wt.id}
              worktree={wt}
              activeWorktreeId={props.activeWorktreeId}
              newConversationOpen={props.newConversationOpen}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
