import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { ANTIGRAVITY_LEVEL_SUFFIX } from '../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { getAgentSessionOptionLaunchCatalog } from '../../../../shared/agent-session/options/agent-session-option-catalog'
import { isNativeChatSupportedAgent } from '../../../../shared/native-chat/native-chat-agent-support'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { chatProviderAgents } from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  getStudioUiState,
  updateStudioUiState,
  type StudioPermissionLevel
} from './studio-ui-store'

// Fork: unified official-CLI launcher, workspace terminal drawer toggle, & conversation activator across all 44 Orca CLIs.

const STRUCTURED_OR_TRANSCRIPT_FALLBACK = new Set<string>([
  'antigravity',
  'claude',
  'codex',
  'kiro',
  'cursor',
  'copilot',
  'opencode',
  'opencode2',
  'omp',
  'hermes',
  'grok',
  'kimi',
  'goose',
  'aug',
  'kilo',
  'mimo-code',
  'droid',
  'qwen-code',
  'cline',
  'devin',
  'codebuddy',
  'mistral-vibe',
  'pi'
])

export function isStructuredChatCli(agent: TuiAgent): boolean {
  const dynamic = chatProviderAgents(LOCAL_EXECUTION_HOST_ID, undefined)
  return dynamic.includes(agent) || STRUCTURED_OR_TRANSCRIPT_FALLBACK.has(agent)
}

export function isNativeChatCanvasCli(agent: TuiAgent): boolean {
  return isStructuredChatCli(agent) || isNativeChatSupportedAgent(agent)
}

function mapStudioPermissionToStructuredMode(level: StudioPermissionLevel): string {
  if (level === 'turbo') {
    return 'full-access'
  }
  if (level === 'auto') {
    return 'accept-edits'
  }
  return 'default'
}

function shellQuoteArg(value: string): string {
  return /^[a-zA-Z0-9._:/@-]+$/.test(value) ? value : JSON.stringify(value)
}

function buildPtyCliArgs(args: {
  agent: TuiAgent
  level: StudioPermissionLevel
  model?: string | null
  effort?: string | null
}): string | undefined {
  const parts: string[] = []
  if (args.agent === 'mistral-vibe') {
    if (args.level === 'turbo') {
      parts.push('--approval-policy', 'auto-approve')
    } else if (args.level === 'auto') {
      parts.push('--approval-policy', 'smart-approve')
    } else {
      parts.push('--approval-policy', 'ask')
    }
    if (args.model) {
      parts.push('--model', shellQuoteArg(args.model))
    }
    if (args.effort) {
      parts.push('--thinking', shellQuoteArg(args.effort))
    }
    return parts.join(' ')
  }
  if (args.agent === 'aider') {
    if (args.level === 'turbo') {
      parts.push('--yes-always')
    }
    if (args.model) {
      parts.push('--model', shellQuoteArg(args.model))
    }
    return parts.length > 0 ? parts.join(' ') : undefined
  }
  if (args.model && !getAgentSessionOptionLaunchCatalog(args.agent)) {
    parts.push('--model', shellQuoteArg(args.model))
  }
  return parts.length > 0 ? parts.join(' ') : undefined
}

function normalizeStructuredModelAndEffort(
  agent: TuiAgent,
  rawModel?: string | null,
  rawEffort?: string | null
): { model?: string; effort?: string } {
  const model = rawModel?.trim() || undefined
  const effort = rawEffort?.trim() || undefined
  if (!model) {
    return effort ? { effort } : {}
  }
  if (agent === 'antigravity' && !effort) {
    const match = ANTIGRAVITY_LEVEL_SUFFIX.exec(model)
    if (match && match[1] && match[2] && !model.startsWith('gpt-oss-')) {
      return { model: match[1], effort: match[2] }
    }
  }
  return { model, ...(effort ? { effort } : {}) }
}

export function resolveDefaultStudioWorktreeId(): string | null {
  const store = useAppStore.getState()
  if (store.activeWorktreeId) {
    return store.activeWorktreeId
  }
  const worktreesByRepo = selectWorktreesByRepo(store)
  // Prefer a native local workspace before falling back to a connected remote machine.
  for (const repo of store.repos) {
    if (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
      continue
    }
    const first = worktreesByRepo[repo.id]?.[0]
    if (first) {
      return first.id
    }
  }
  for (const repo of store.repos) {
    const first = worktreesByRepo[repo.id]?.[0]
    if (first) {
      return first.id
    }
  }
  return null
}

export function launchStudioCliConversation(args: {
  agent: TuiAgent
  prompt?: string
  promptDelivery?: 'auto-submit' | 'draft'
  worktreeId?: string | null
  permission: StudioPermissionLevel
  model?: string | null
  effort?: string | null
  launchAccountId?: string | null
  attachedFiles?: readonly string[]
}): boolean {
  const store = useAppStore.getState()
  const targetWorktreeId = args.worktreeId ?? resolveDefaultStudioWorktreeId()
  if (!targetWorktreeId) {
    store.openModal('add-repo')
    return false
  }

  if (store.activeView !== 'terminal') {
    store.setActiveView('terminal')
  }
  if (store.activeWorktreeId !== targetWorktreeId) {
    activateAndRevealWorktree(targetWorktreeId)
  }

  const ui = getStudioUiState()
  const chosenModel =
    args.model !== undefined ? args.model : (ui.draftModelByAgent[args.agent] ?? null)
  const chosenEffort =
    args.effort !== undefined ? args.effort : (ui.draftEffortByAgent[args.agent] ?? null)

  const trimmed = args.prompt?.trim() ?? ''
  const attachmentPrefix =
    args.attachedFiles && args.attachedFiles.length > 0
      ? `${args.attachedFiles.map((filePath) => `@${filePath}`).join(' ')}\n`
      : ''
  const fullPrompt = `${attachmentPrefix}${trimmed}`.trim()
  const structured = isStructuredChatCli(args.agent)
  const normalized = normalizeStructuredModelAndEffort(args.agent, chosenModel, chosenEffort)
  const cliArgs = structured
    ? undefined
    : buildPtyCliArgs({
        agent: args.agent,
        level: args.permission,
        model: chosenModel,
        effort: chosenEffort
      })

  const sharedOptions: Record<string, string> = {
    [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: mapStudioPermissionToStructuredMode(args.permission),
    ...(normalized.model ? { model: normalized.model } : {}),
    ...(normalized.effort ? { effort: normalized.effort } : {})
  }

  updateStudioUiState({
    newConversationOpen: false,
    activeDrawer: 'none',
    terminalReturnTarget: null,
    draftAgent: args.agent,
    draftPermission: args.permission,
    draftTargetWorktreeId: targetWorktreeId
  })

  const outcome = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    agent: args.agent,
    worktreeId: targetWorktreeId,
    preferredSurface: 'chat',
    ...(structured ? { requestedSurface: 'chat' as const } : {}),
    ...(structured
      ? { chatSessionOptions: sharedOptions }
      : getAgentSessionOptionLaunchCatalog(args.agent)
        ? { sessionOptions: sharedOptions }
        : {}),
    ...(cliArgs ? { agentArgs: cliArgs } : {}),
    ...(args.launchAccountId ? { launchAccountId: args.launchAccountId } : {}),
    ...(fullPrompt
      ? { prompt: fullPrompt, promptDelivery: args.promptDelivery ?? ('auto-submit' as const) }
      : {}),
    activate: true
  })

  return outcome !== null
}

export function activateStudioConversation(worktreeId: string, tab: Tab): void {
  const store = useAppStore.getState()
  updateStudioUiState({
    newConversationOpen: false,
    activeDrawer: 'none',
    terminalReturnTarget: null
  })
  if (store.activeView !== 'terminal') {
    store.setActiveView('terminal')
  }
  if (store.activeWorktreeId !== worktreeId) {
    activateAndRevealWorktree(worktreeId)
  }
  if (isStructuredTab(tab)) {
    activateStructuredAgentSessionTab({ worktreeId, tabId: tab.id })
    return
  }
  store.focusGroup(worktreeId, tab.groupId)
  store.activateTab(tab.id, { worktreeId })
  if (tab.contentType === 'terminal') {
    store.setActiveTab(tab.entityId)
    store.setActiveTabType('terminal', worktreeId)
    activateTerminalTabOnOwner(worktreeId, tab.entityId, null)
  } else if (tab.contentType === 'browser') {
    store.setActiveTabType('browser', worktreeId)
  } else {
    store.setActiveFile(tab.entityId)
    store.setActiveTabType('editor', worktreeId)
  }
}
