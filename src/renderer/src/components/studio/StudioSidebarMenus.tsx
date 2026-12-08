import React from 'react'
import {
  ArrowRightLeft,
  Copy,
  FolderOpen,
  GitBranch,
  Pencil,
  Plus,
  SquareTerminal,
  Trash2
} from 'lucide-react'
import { structuredAgentSessionPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import {
  isStructuredTab,
  structuredAgentSessionStatusPaneKey
} from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { Worktree } from '../../../../shared/worktree/types'
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator
} from '@/components/ui/context-menu'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { getRepoWorkspaceCreationTargetHint } from '@/lib/workspace/creation/project-host-workspace-target'
import { useAppStore } from '@/store/index'
import { activateStudioConversation } from './studio-cli-launch'
import { openActiveStudioHandoverDialog } from './studio-session-handover'
import { openStudioNewConversation, updateStudioUiState } from './studio-ui-store'
import { toggleStudioWorkspaceTerminal } from './studio-workspace-terminal'

// Fork: live per-conversation status selector + Project & Session context/three-dots menu actions for Studio sidebar.

export type StudioConversationLiveStatus = 'idle' | 'working' | 'working-subagents' | 'waiting'

export function useStudioTabLiveStatus(tab: Tab): StudioConversationLiveStatus {
  return useAppStore((s): StudioConversationLiveStatus => {
    const map = s.agentStatusByPaneKey
    let entry =
      isStructuredTab(tab) && tab.entityId
        ? (map.get(structuredAgentSessionPaneKey(tab.id, tab.entityId)) ??
          map.get(structuredAgentSessionStatusPaneKey(tab.entityId)))
        : undefined

    if (!entry && tab.contentType === 'terminal' && tab.entityId) {
      const entityPrefix = `${tab.entityId}:`
      const tabPrefix = `${tab.id}:`
      for (const [key, candidate] of map.entries()) {
        if (key.startsWith(entityPrefix) || key.startsWith(tabPrefix)) {
          entry = candidate
          break
        }
      }
    }

    if (!entry) {
      return 'idle'
    }
    if (entry.state === 'waiting' || entry.state === 'blocked') {
      return 'waiting'
    }
    if (entry.state === 'working') {
      const hasSubagents = (entry.subagents ?? []).some(
        (sub) => sub.state === 'working' || sub.state === 'waiting' || sub.state === 'blocked'
      )
      return hasSubagents ? 'working-subagents' : 'working'
    }
    return 'idle'
  })
}

export function runProjectAction(
  action: 'new-chat' | 'new-worktree' | 'terminal' | 'open-folder' | 'copy-path' | 'remove',
  repo: Repo,
  primaryWorktree: Worktree | null
): void {
  const state = useAppStore.getState()
  const hostId = getRepoExecutionHostId(repo)
  const targetPath = primaryWorktree?.path || repo.path

  switch (action) {
    case 'new-chat':
      state.setActiveView('terminal')
      openStudioNewConversation(primaryWorktree?.id ?? null)
      return
    case 'new-worktree':
      state.openModal('new-workspace-composer', {
        initialRepoId: repo.id,
        initialWorkspaceTarget: getRepoWorkspaceCreationTargetHint(repo, state.projectHostSetups),
        ...(primaryWorktree ? { initialParentWorktreeId: primaryWorktree.id } : {}),
        telemetrySource: 'sidebar'
      })
      return
    case 'terminal':
      if (primaryWorktree) {
        updateStudioUiState({ newConversationOpen: false })
        state.setActiveView('terminal')
        state.setActiveWorktree(primaryWorktree.id)
        toggleStudioWorkspaceTerminal()
      }
      return
    case 'open-folder':
      if (targetPath) {
        void window.api.shell.openPath(targetPath, hostId)
      }
      return
    case 'copy-path':
      if (targetPath) {
        window.api.ui.writeClipboardText(targetPath)
      }
      return
    case 'remove':
      state.openModal('confirm-remove-folder', {
        repoId: repo.id,
        displayName: repo.displayName,
        hostId
      })
  }
}

export function runConversationAction(
  action: 'handover' | 'terminal' | 'open-folder' | 'close',
  worktree: Worktree,
  tab: Tab
): void {
  const state = useAppStore.getState()
  switch (action) {
    case 'handover':
      activateStudioConversation(worktree.id, tab)
      window.setTimeout(() => void openActiveStudioHandoverDialog(), 40)
      return
    case 'terminal':
      activateStudioConversation(worktree.id, tab)
      toggleStudioWorkspaceTerminal()
      return
    case 'open-folder':
      if (worktree.path) {
        void window.api.shell.openPath(worktree.path, worktree.hostId ?? 'local')
      }
      return
    case 'close':
      state.closeUnifiedTab(tab.id, { recordInteraction: true })
  }
}

export function StudioProjectDropdownContent(props: {
  repo: Repo
  primaryWorktree: Worktree | null
}): React.JSX.Element {
  const t = useTranslate()
  const isGit = !isFolderRepo(props.repo)
  return (
    <DropdownMenuContent align="end" className="w-52">
      <DropdownMenuItem
        onSelect={() => runProjectAction('new-chat', props.repo, props.primaryWorktree)}
      >
        <Plus className="size-3.5" />
        <span>{t('studio.projectMenu.newConversation', 'New conversation')}</span>
      </DropdownMenuItem>
      {isGit ? (
        <DropdownMenuItem
          onSelect={() => runProjectAction('new-worktree', props.repo, props.primaryWorktree)}
        >
          <GitBranch className="size-3.5" />
          <span>{t('studio.projectMenu.newWorktree', 'New worktree / branch…')}</span>
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        onSelect={() => runProjectAction('terminal', props.repo, props.primaryWorktree)}
      >
        <SquareTerminal className="size-3.5" />
        <span>{t('studio.projectMenu.openTerminal', 'Open terminal')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => runProjectAction('open-folder', props.repo, props.primaryWorktree)}
      >
        <FolderOpen className="size-3.5" />
        <span>{t('studio.projectMenu.openFolder', 'Open folder')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => runProjectAction('copy-path', props.repo, props.primaryWorktree)}
      >
        <Copy className="size-3.5" />
        <span>{t('studio.projectMenu.copyPath', 'Copy folder path')}</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        onSelect={() => runProjectAction('remove', props.repo, props.primaryWorktree)}
      >
        <Trash2 className="size-3.5" />
        <span>{t('studio.projectMenu.removeProject', 'Remove project…')}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}

export function StudioProjectContextContent(props: {
  repo: Repo
  primaryWorktree: Worktree | null
}): React.JSX.Element {
  const t = useTranslate()
  const isGit = !isFolderRepo(props.repo)
  return (
    <ContextMenuContent className="w-52">
      <ContextMenuItem
        onSelect={() => runProjectAction('new-chat', props.repo, props.primaryWorktree)}
      >
        <Plus className="size-3.5" />
        <span>{t('studio.projectMenu.newConversation', 'New conversation')}</span>
      </ContextMenuItem>
      {isGit ? (
        <ContextMenuItem
          onSelect={() => runProjectAction('new-worktree', props.repo, props.primaryWorktree)}
        >
          <GitBranch className="size-3.5" />
          <span>{t('studio.projectMenu.newWorktree', 'New worktree / branch…')}</span>
        </ContextMenuItem>
      ) : null}
      <ContextMenuItem
        onSelect={() => runProjectAction('terminal', props.repo, props.primaryWorktree)}
      >
        <SquareTerminal className="size-3.5" />
        <span>{t('studio.projectMenu.openTerminal', 'Open terminal')}</span>
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => runProjectAction('open-folder', props.repo, props.primaryWorktree)}
      >
        <FolderOpen className="size-3.5" />
        <span>{t('studio.projectMenu.openFolder', 'Open folder')}</span>
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => runProjectAction('copy-path', props.repo, props.primaryWorktree)}
      >
        <Copy className="size-3.5" />
        <span>{t('studio.projectMenu.copyPath', 'Copy folder path')}</span>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        variant="destructive"
        onSelect={() => runProjectAction('remove', props.repo, props.primaryWorktree)}
      >
        <Trash2 className="size-3.5" />
        <span>{t('studio.projectMenu.removeProject', 'Remove project…')}</span>
      </ContextMenuItem>
    </ContextMenuContent>
  )
}

export function StudioSessionDropdownContent(props: {
  worktree: Worktree
  tab: Tab
  onStartRename: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenuContent align="end" className="w-52">
      <DropdownMenuItem onSelect={props.onStartRename}>
        <Pencil className="size-3.5" />
        <span>{t('studio.sessionMenu.rename', 'Rename conversation')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => runConversationAction('handover', props.worktree, props.tab)}
      >
        <ArrowRightLeft className="size-3.5" />
        <span>{t('studio.sessionMenu.handover', 'Hand over to another CLI…')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => runConversationAction('terminal', props.worktree, props.tab)}
      >
        <SquareTerminal className="size-3.5" />
        <span>{t('studio.sessionMenu.openTerminal', 'Open workspace terminal')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => runConversationAction('open-folder', props.worktree, props.tab)}
      >
        <FolderOpen className="size-3.5" />
        <span>{t('studio.sessionMenu.openFolder', 'Open folder')}</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        onSelect={() => runConversationAction('close', props.worktree, props.tab)}
      >
        <Trash2 className="size-3.5" />
        <span>{t('studio.sessionMenu.close', 'Close conversation')}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}

export function StudioSessionContextContent(props: {
  worktree: Worktree
  tab: Tab
  onStartRename: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <ContextMenuContent className="w-52">
      <ContextMenuItem onSelect={props.onStartRename}>
        <Pencil className="size-3.5" />
        <span>{t('studio.sessionMenu.rename', 'Rename conversation')}</span>
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => runConversationAction('handover', props.worktree, props.tab)}
      >
        <ArrowRightLeft className="size-3.5" />
        <span>{t('studio.sessionMenu.handover', 'Hand over to another CLI…')}</span>
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => runConversationAction('terminal', props.worktree, props.tab)}
      >
        <SquareTerminal className="size-3.5" />
        <span>{t('studio.sessionMenu.openTerminal', 'Open workspace terminal')}</span>
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => runConversationAction('open-folder', props.worktree, props.tab)}
      >
        <FolderOpen className="size-3.5" />
        <span>{t('studio.sessionMenu.openFolder', 'Open folder')}</span>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        variant="destructive"
        onSelect={() => runConversationAction('close', props.worktree, props.tab)}
      >
        <Trash2 className="size-3.5" />
        <span>{t('studio.sessionMenu.close', 'Close conversation')}</span>
      </ContextMenuItem>
    </ContextMenuContent>
  )
}
