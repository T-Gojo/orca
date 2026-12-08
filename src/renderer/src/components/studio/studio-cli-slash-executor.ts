import { useCallback, useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { AgentType } from '../../../../shared/agent-status/contracts/agent-status-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isAiVaultAgent } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type { NativeChatPickerItem } from '../../../../shared/native-chat/input/composer/native-chat-picker-items'
import {
  isStudioInterceptedSlashAction,
  parseLeadingSlashCommand,
  resolveStudioSlashEntry,
  type StudioUiSlashTarget
} from '../../../../shared/studio/studio-cli-slash-catalog'
import type { NativeChatPickerState } from '@/components/native-chat/composer/pickers/use-native-chat-picker-state'
import type { NativeChatResumeCommand } from '@/components/native-chat/composer/pickers/use-native-chat-resume-command'
import type { NativeChatStructuredComposerTransport } from '@/components/native-chat/composer/submit/native-chat-structured-composer-transport'
import {
  writeNativeChatComposerText,
  type NativeChatComposerInput
} from '@/components/native-chat/composer/editor/native-chat-composer-input'
import { findNativeChatTabOwnerWorktreeId } from '@/components/native-chat/pane/ownership/native-chat-tab-owner'
import { openAgentSessionHistoryModal } from '@/components/right-sidebar/ai-vault/panel/agent-session-history-modal'
import { selectAiVaultPanelWorkspace } from '@/components/right-sidebar/ai-vault/scope/ai-vault-panel-workspace'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { openDetachedCompanionHub } from './StudioSidebar'
import {
  openStudioCliModal,
  openStudioNewConversation,
  toggleStudioDrawer,
  updateStudioUiState
} from './studio-ui-store'

// Fork: executes Studio-intercepted & official-CLI slash commands across NativeChatView and Studio composers.

function toStudioAgent(agent: string): TuiAgent {
  return isTuiAgent(agent) ? agent : 'antigravity'
}

function resolveWorktreePath(worktreeId: string | null | undefined): string | undefined {
  if (!worktreeId) {
    return undefined
  }
  const state = useAppStore.getState()
  const worktreesByRepo = selectWorktreesByRepo(state)
  for (const repo of state.repos) {
    if (worktreeId.startsWith(`${repo.id}::`)) {
      const found = worktreesByRepo[repo.id]?.find((wt) => wt.id === worktreeId)
      if (found?.path) {
        return found.path
      }
    }
  }
  return undefined
}

function executeStudioUiTarget(target: StudioUiSlashTarget, worktreeId?: string | null): void {
  const store = useAppStore.getState()
  switch (target) {
    case 'review':
      store.setActiveView('terminal')
      updateStudioUiState({ activeDrawer: 'review' })
      return
    case 'files':
      store.setActiveView('terminal')
      updateStudioUiState({ activeDrawer: 'files' })
      return
    case 'terminal':
      store.setActiveView('terminal')
      toggleStudioDrawer('terminal')
      return
    case 'plugins':
      store.setActiveView('skills')
      return
    case 'settings':
      store.setActiveView('settings')
      return
    case 'automations':
      store.setActiveView('automations')
      return
    case 'companion':
      openDetachedCompanionHub('ecosystem')
      return
    case 'new-conversation':
      store.setActiveView('terminal')
      openStudioNewConversation(worktreeId ?? store.activeWorktreeId)
  }
}

export function matchesStudioInterceptedSlashDraft(
  agent: string,
  draft: string,
  options?: { allowCodexNativeUsage?: boolean }
): boolean {
  const parsed = parseLeadingSlashCommand(draft)
  if (!parsed) {
    return false
  }
  if (options?.allowCodexNativeUsage && agent === 'codex' && parsed.name === 'usage') {
    return false
  }
  const entry = resolveStudioSlashEntry(agent, parsed.name)
  return Boolean(entry && isStudioInterceptedSlashAction(entry.actionKind))
}

export function tryExecuteStudioSlashCommand(args: {
  draft: string
  agent: string
  worktreeId?: string | null
  allowCodexNativeUsage?: boolean
  stageWithoutSession?: boolean
}): boolean {
  const parsed = parseLeadingSlashCommand(args.draft)
  if (!parsed) {
    return false
  }
  if (args.allowCodexNativeUsage && args.agent === 'codex' && parsed.name === 'usage') {
    return false
  }
  const tuiAgent = toStudioAgent(args.agent)
  const entry = resolveStudioSlashEntry(args.agent, parsed.name)

  if (entry) {
    if (entry.actionKind === 'usage') {
      openStudioCliModal({ kind: 'usage', agent: tuiAgent, command: entry.name })
      return true
    }
    if (entry.actionKind === 'cli-exec') {
      openStudioCliModal({
        kind: 'cli-output',
        agent: tuiAgent,
        command: entry.name,
        args: parsed.args,
        cwd: resolveWorktreePath(args.worktreeId)
      })
      return true
    }
    if (entry.actionKind === 'studio-ui' && entry.studioTarget) {
      executeStudioUiTarget(entry.studioTarget, args.worktreeId)
      return true
    }
  }

  if (args.stageWithoutSession) {
    if (parsed.name === 'clear') {
      return true
    }
    if (parsed.name === 'resume' || parsed.name === 'sessions') {
      const state = useAppStore.getState()
      const wtId = args.worktreeId ?? state.activeWorktreeId
      if (wtId && selectAiVaultPanelWorkspace(state, { worktreeId: wtId }).worktree) {
        openAgentSessionHistoryModal({
          workspace: { worktreeId: wtId },
          chatTabId: '',
          initialQuery: parsed.args,
          ...(isAiVaultAgent(tuiAgent) ? { agent: tuiAgent } : {})
        })
      } else {
        openDetachedCompanionHub('vault')
      }
      return true
    }
    if (parsed.name === 'mcp' || parsed.name === 'model' || parsed.name === 'effort') {
      openStudioCliModal({
        kind: 'cli-output',
        agent: tuiAgent,
        command: parsed.name,
        args: parsed.args,
        cwd: resolveWorktreePath(args.worktreeId)
      })
      return true
    }
  }

  return false
}

export function consumeStudioSlashInNativeChat(args: {
  draft: string
  agent: AgentType
  structuredWorktreeId?: string
  terminalTabId: string
  allowCodexNativeUsage: boolean
  stripLeadingOnly?: boolean
  editor: {
    textareaRef: RefObject<NativeChatComposerInput | null>
    setDraft: (value: string) => void
    setCaret: Dispatch<SetStateAction<number>>
    setActiveSuggestion: Dispatch<SetStateAction<number>>
  }
  setNotice: (notice: string | null) => void
  clearSkillOrigin?: () => void
}): boolean {
  const worktreeId =
    args.structuredWorktreeId ??
    findNativeChatTabOwnerWorktreeId(useAppStore.getState(), args.terminalTabId)
  if (
    !tryExecuteStudioSlashCommand({
      draft: args.draft,
      agent: args.agent,
      worktreeId,
      allowCodexNativeUsage: args.allowCodexNativeUsage
    })
  ) {
    return false
  }
  args.clearSkillOrigin?.()
  const nextText = args.stripLeadingOnly
    ? (args.editor.textareaRef.current?.value ?? '').replace(/^\/\S*\s*/, '')
    : ''
  args.editor.textareaRef.current?.focus()
  args.editor.setDraft(nextText)
  args.editor.setCaret(nextText.length)
  args.editor.setActiveSuggestion(0)
  args.setNotice(null)
  const input = args.editor.textareaRef.current
  if (input) {
    writeNativeChatComposerText(input, nextText, nextText.length)
  }
  return true
}

export function useStudioNativeChatSlashCommand(args: {
  structuredTransport:
    | Pick<NativeChatStructuredComposerTransport, 'worktreeId' | 'accountUsage'>
    | undefined
  agent: AgentType
  terminalTabId: string
  picker: Pick<NativeChatPickerState, 'autocomplete' | 'isPickedSkill' | 'clearSkillOrigin'>
  editor: {
    textareaRef: RefObject<NativeChatComposerInput | null>
    setDraft: (value: string) => void
    setCaret: Dispatch<SetStateAction<number>>
    setActiveSuggestion: Dispatch<SetStateAction<number>>
  }
  setNotice: (notice: string | null) => void
}): NativeChatResumeCommand {
  const { structuredTransport, agent, terminalTabId, picker, editor, setNotice } = args
  const { autocomplete, isPickedSkill, clearSkillOrigin } = picker
  const allowCodexNativeUsage = structuredTransport?.accountUsage !== undefined
  const structuredWorktreeId = structuredTransport?.worktreeId

  const matchesDraft = useCallback(
    (draft: string): boolean =>
      !isPickedSkill(draft) &&
      matchesStudioInterceptedSlashDraft(agent, draft, { allowCodexNativeUsage }),
    [agent, allowCodexNativeUsage, isPickedSkill]
  )

  const consume = useCallback(
    (draft: string): boolean =>
      !isPickedSkill(draft) &&
      consumeStudioSlashInNativeChat({
        draft,
        agent,
        structuredWorktreeId,
        terminalTabId,
        allowCodexNativeUsage,
        editor,
        setNotice
      }),
    [
      agent,
      allowCodexNativeUsage,
      editor,
      isPickedSkill,
      setNotice,
      structuredWorktreeId,
      terminalTabId
    ]
  )

  const interceptPick = useCallback(
    <TItem extends NativeChatPickerItem>(pick: (item: TItem) => void) =>
      (item: TItem) => {
        const leading = autocomplete.mode === 'slash' && autocomplete.dispatchable
        if (
          leading &&
          item.kind === 'command' &&
          item.orcaOwned &&
          consumeStudioSlashInNativeChat({
            draft: `/${item.name}`,
            agent,
            structuredWorktreeId,
            terminalTabId,
            allowCodexNativeUsage,
            stripLeadingOnly: true,
            editor,
            setNotice,
            clearSkillOrigin
          })
        ) {
          return
        }
        pick(item)
      },
    [
      agent,
      allowCodexNativeUsage,
      autocomplete,
      clearSkillOrigin,
      editor,
      setNotice,
      structuredWorktreeId,
      terminalTabId
    ]
  )

  return useMemo(
    () => ({ matchesDraft, consume, interceptPick }),
    [consume, interceptPick, matchesDraft]
  )
}
