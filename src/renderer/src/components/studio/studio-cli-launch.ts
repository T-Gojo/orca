import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { isNativeChatSupportedAgent } from '../../../../shared/native-chat/native-chat-agent-support'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { chatProviderAgents } from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { updateStudioUiState, type StudioPermissionLevel } from './studio-ui-store'

// Fork: unified official-CLI launcher & conversation activator across all 44 Orca CLIs.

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

function extraCliArgsForPermission(
  agent: TuiAgent,
  level: StudioPermissionLevel
): string | undefined {
  if (agent === 'mistral-vibe') {
    if (level === 'turbo') {
      return '--approval-policy auto-approve'
    }
    if (level === 'auto') {
      return '--approval-policy smart-approve'
    }
    return '--approval-policy ask'
  }
  if (agent === 'aider' && level === 'turbo') {
    return '--yes-always'
  }
  return undefined
}

export function resolveDefaultStudioWorktreeId(): string | null {
  const store = useAppStore.getState()
  if (store.activeWorktreeId) {
    return store.activeWorktreeId
  }
  const worktreesByRepo = selectWorktreesByRepo(store)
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
  worktreeId?: string | null
  permission: StudioPermissionLevel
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

  const trimmed = args.prompt?.trim() ?? ''
  const attachmentPrefix =
    args.attachedFiles && args.attachedFiles.length > 0
      ? `${args.attachedFiles.map((filePath) => `@${filePath}`).join(' ')}\n`
      : ''
  const fullPrompt = `${attachmentPrefix}${trimmed}`.trim()
  const structured = isStructuredChatCli(args.agent)
  const cliArgs = structured ? undefined : extraCliArgsForPermission(args.agent, args.permission)

  updateStudioUiState({
    newConversationOpen: false,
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
      ? {
          chatSessionOptions: {
            [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: mapStudioPermissionToStructuredMode(
              args.permission
            )
          }
        }
      : {}),
    ...(cliArgs ? { agentArgs: cliArgs } : {}),
    ...(fullPrompt ? { prompt: fullPrompt, promptDelivery: 'auto-submit' as const } : {}),
    activate: true
  })

  return outcome !== null
}

export function activateStudioConversation(worktreeId: string, tab: Tab): void {
  const store = useAppStore.getState()
  updateStudioUiState({ newConversationOpen: false })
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
