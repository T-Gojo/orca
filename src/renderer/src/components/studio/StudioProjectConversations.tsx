import React, { useMemo, useState } from 'react'
import { Folder, FolderOpen, Loader2, MoreHorizontal, Plus } from 'lucide-react'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { activateStudioConversation } from './studio-cli-launch'
import {
  StudioProjectContextContent,
  StudioProjectDropdownContent,
  StudioSessionContextContent,
  StudioSessionDropdownContent,
  useStudioTabLiveStatus
} from './StudioSidebarMenus'
import {
  openStudioNewConversation,
  toggleStudioProjectCollapsed,
  useStudioUiSelector
} from './studio-ui-store'

// Fork: O(1) scoped per-project & per-worktree conversation tree rows with live status, inline rename, and context/three-dots menus.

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

function StudioConversationRow(props: {
  worktree: Worktree
  tab: Tab
  isCurrent: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const status = useStudioTabLiveStatus(props.tab)
  const title = resolveConversationLabel(props.tab, props.worktree.branch)
  const age = formatCompactRelativeAge(props.tab.lastFocusedAt ?? props.tab.createdAt)

  const [renaming, setRenaming] = useState(false)
  const [draftTitle, setDraftTitle] = useState(title)
  const [menuOpen, setMenuOpen] = useState(false)

  const beginRename = (): void => {
    setDraftTitle(title)
    setRenaming(true)
  }

  const commitRename = (): void => {
    const trimmed = draftTitle.trim()
    useAppStore.getState().setTabCustomLabel(props.tab.id, trimmed || null, {
      recordInteraction: true
    })
    setRenaming(false)
  }

  if (renaming) {
    return (
      <div className="flex w-full items-center rounded-md bg-studio-pill-active px-2 py-1">
        <input
          autoFocus
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isImeOwnedKeyboardEvent(e)) {
              e.preventDefault()
              commitRename()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setRenaming(false)
            }
          }}
          aria-label={t('studio.sessionMenu.renameInput', 'Conversation title')}
          className="w-full bg-transparent text-xs font-medium text-foreground focus:outline-none"
        />
      </div>
    )
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-current={props.isCurrent || undefined}
          data-studio-session-status={status}
          className={cn(
            'group/row flex w-full items-center justify-between gap-1 rounded-md px-2.5 py-1.5 text-xs transition-colors',
            props.isCurrent
              ? 'bg-studio-pill-active font-medium text-foreground'
              : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
          )}
        >
          <button
            type="button"
            onClick={() => activateStudioConversation(props.worktree.id, props.tab)}
            onDoubleClick={beginRename}
            title={title}
            className="min-w-0 flex-1 truncate text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {title}
          </button>

          <span className="flex shrink-0 items-center gap-1 tabular-nums text-2xs text-muted-foreground">
            {status === 'working-subagents' ? (
              <>
                <SubagentClusterGlyph className="text-foreground" />
                <Loader2
                  className="size-3 animate-spin text-foreground"
                  aria-label={t('studio.sessionStatus.workingSubagents', 'Working with subagents')}
                />
              </>
            ) : status === 'working' ? (
              <Loader2
                className="size-3 animate-spin text-foreground"
                aria-label={t('studio.sessionStatus.working', 'Working')}
              />
            ) : status === 'waiting' ? (
              <span
                className="size-2 rounded-full bg-studio-send-accent"
                title={t('studio.sessionStatus.waiting', 'Waiting for input')}
                aria-label={t('studio.sessionStatus.waiting', 'Waiting for input')}
              />
            ) : (
              <span
                className={cn(
                  menuOpen ? 'hidden' : 'group-hover/row:hidden group-focus-within/row:hidden'
                )}
              >
                {age}
              </span>
            )}

            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-studio-session-more="true"
                  aria-label={t('studio.sessionMenu.moreAria', 'Options for {{title}}', { title })}
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    'rounded p-0.5 text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    menuOpen
                      ? 'opacity-100'
                      : 'hidden group-hover/row:inline-flex group-focus-within/row:inline-flex'
                  )}
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <StudioSessionDropdownContent
                worktree={props.worktree}
                tab={props.tab}
                onStartRename={beginRename}
              />
            </DropdownMenu>
          </span>
        </div>
      </ContextMenuTrigger>

      <StudioSessionContextContent
        worktree={props.worktree}
        tab={props.tab}
        onStartRename={beginRename}
      />
    </ContextMenu>
  )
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
      {conversationTabs.map((tab) => (
        <StudioConversationRow
          key={tab.id}
          worktree={props.worktree}
          tab={tab}
          isCurrent={
            !props.newConversationOpen &&
            props.activeWorktreeId === props.worktree.id &&
            activeTabId === tab.id
          }
        />
      ))}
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
  const [menuOpen, setMenuOpen] = useState(false)

  const query = props.filterQuery.trim().toLowerCase()
  if (query && !props.repo.displayName.toLowerCase().includes(query)) {
    return null
  }

  const primaryWorktree = worktrees[0] ?? null
  const primaryWorktreeId = primaryWorktree?.id ?? null

  return (
    <div className="flex flex-col gap-0.5">
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="group flex items-center justify-between rounded-md px-2 py-1 hover:bg-accent/50">
            <button
              type="button"
              onClick={() => toggleStudioProjectCollapsed(props.repo.id)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-muted-foreground group-hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {collapsed ? (
                <Folder className="size-3.5 shrink-0" />
              ) : (
                <FolderOpen className="size-3.5 shrink-0" />
              )}
              <span className="truncate">{props.repo.displayName}</span>
            </button>

            <span className="flex shrink-0 items-center gap-0.5">
              <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-studio-project-more="true"
                    aria-label={t('studio.projectMenu.moreAria', 'Options for {{project}}', {
                      project: props.repo.displayName
                    })}
                    onClick={(e) => e.stopPropagation()}
                    className={cn(
                      'rounded p-0.5 text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    )}
                  >
                    <MoreHorizontal className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <StudioProjectDropdownContent repo={props.repo} primaryWorktree={primaryWorktree} />
              </DropdownMenu>

              {primaryWorktreeId ? (
                <button
                  type="button"
                  aria-label={t('studio.sidebar.newInProject', 'New conversation in {{project}}', {
                    project: props.repo.displayName
                  })}
                  onClick={() => openStudioNewConversation(primaryWorktreeId)}
                  className={cn(
                    'rounded p-0.5 text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  )}
                >
                  <Plus className="size-3.5" />
                </button>
              ) : null}
            </span>
          </div>
        </ContextMenuTrigger>

        <StudioProjectContextContent repo={props.repo} primaryWorktree={primaryWorktree} />
      </ContextMenu>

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
