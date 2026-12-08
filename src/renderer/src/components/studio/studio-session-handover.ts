import { toast } from 'sonner'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionHistoryResult } from '../../../../shared/agent-session/agent-session-wire'
import {
  buildAgentSessionContinuationPrompt,
  type AgentSessionContinuationContextMode,
  type AgentSessionContinuationRequest
} from '../../../../shared/agent-session/conversation-context/agent-session-continuation'
import { projectStructuredAgentSessionMessages } from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { resolveNativeChatSessionContext } from '@/components/native-chat/pane/routing/native-chat-session-context'
import { translate } from '@/i18n/i18n'
import { getAgentCatalog, getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { launchStudioCliConversation, resolveDefaultStudioWorktreeId } from './studio-cli-launch'
import { formatCachedPtyTranscript } from './studio-pty-transcript-cache'
import { getStudioUiState, openStudioContinuationDialog } from './studio-ui-store'

// Fork: mid-session cross-CLI handover (e.g. Antigravity <-> Claude Code <-> Codex <-> Kiro <-> Mistral Vibe).

const AGENT_HANDOVER_ALIASES: Readonly<Record<string, TuiAgent>> = {
  agy: 'antigravity',
  antigravity: 'antigravity',
  claude: 'claude',
  'claude-code': 'claude',
  claudecode: 'claude',
  openclaude: 'openclaude',
  codex: 'codex',
  chatgpt: 'codex',
  gpt: 'codex',
  openai: 'codex',
  kiro: 'kiro',
  'kiro-cli': 'kiro',
  mistral: 'mistral-vibe',
  'mistral-vibe': 'mistral-vibe',
  vibe: 'mistral-vibe',
  opencode: 'opencode',
  opencode2: 'opencode2',
  cursor: 'cursor',
  'cursor-agent': 'cursor',
  copilot: 'copilot',
  hermes: 'hermes',
  grok: 'grok',
  kimi: 'kimi',
  aider: 'aider',
  goose: 'goose',
  droid: 'droid',
  qwen: 'qwen-code',
  'qwen-code': 'qwen-code',
  pi: 'pi'
}

export function resolveHandoverTargetAgent(query: string): TuiAgent | null {
  const cleaned = query.trim().toLowerCase()
  if (!cleaned) {
    return null
  }
  const direct = AGENT_HANDOVER_ALIASES[cleaned]
  if (direct) {
    return direct
  }
  if (isTuiAgent(cleaned)) {
    return cleaned
  }
  for (const entry of getAgentCatalog()) {
    if (
      entry.label.toLowerCase() === cleaned ||
      entry.cmd.toLowerCase() === cleaned ||
      entry.label.toLowerCase().includes(cleaned)
    ) {
      return entry.id
    }
  }
  return null
}

function resolveWorktreeFolderPath(worktreeId: string): string {
  const state = useAppStore.getState()
  const worktreesByRepo = selectWorktreesByRepo(state)
  for (const repo of state.repos) {
    if (worktreeId.startsWith(`${repo.id}::`)) {
      const wt = worktreesByRepo[repo.id]?.find((item) => item.id === worktreeId)
      if (wt?.path) {
        return wt.path
      }
      return repo.path
    }
  }
  return ''
}

export async function prepareActiveStudioContinuationRequest(): Promise<AgentSessionContinuationRequest | null> {
  const state = useAppStore.getState()
  const worktreeId = state.activeWorktreeId ?? resolveDefaultStudioWorktreeId()
  if (!worktreeId) {
    return null
  }
  const workspacePath = resolveWorktreeFolderPath(worktreeId)
  const unifiedTabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const groups = state.groupsByWorktree[worktreeId] ?? []
  const activeGroupId = state.activeGroupIdByWorktree[worktreeId] ?? groups[0]?.id
  const focusedGroup = groups.find((g) => g.id === activeGroupId) ?? groups[0]
  const activeTab =
    (focusedGroup?.activeTabId
      ? unifiedTabs.find((t) => t.id === focusedGroup.activeTabId)
      : null) ??
    unifiedTabs[0] ??
    null

  if (!activeTab) {
    return null
  }

  const sourceTitle =
    activeTab.customLabel?.trim() ||
    activeTab.generatedLabel?.trim() ||
    activeTab.aiVaultTitle?.title?.trim() ||
    activeTab.label?.trim() ||
    null

  if (isStructuredTab(activeTab)) {
    const sourceAgent = isTuiAgent(activeTab.agentSessionAgent)
      ? activeTab.agentSessionAgent
      : 'antigravity'
    const target = structuredAgentSessionTargetForHost(activeTab.executionHostId) ?? {
      kind: 'local' as const
    }
    const history = await callStructuredAgentSession<AgentSessionHistoryResult>(
      target,
      'agentSession.history',
      { sessionId: activeTab.entityId, direction: 'tail', limit: 200 }
    ).catch(() => null)

    if (!history || !history.ok) {
      return null
    }
    const messages = projectStructuredAgentSessionMessages(
      history.page.items,
      [],
      history.page.submissions
    )
    const context = await resolveNativeChatSessionContext({
      target,
      sessionId: activeTab.entityId,
      worktreeId,
      epoch: history.page.epoch,
      messages
    }).catch(() => null)

    const capturedText = context?.capturedText?.trim() ?? ''
    if (!capturedText) {
      return null
    }
    return {
      source: {
        sourceKind: 'chat',
        sourceAgent,
        sourceTitle,
        sourceWorkingDirectory: workspacePath || null,
        transcriptPath: context?.transcriptPath ?? null,
        capturedText
      },
      worktreeId,
      groupId: activeTab.groupId,
      workspacePath,
      initialCwd: workspacePath,
      launchSource: 'native_chat'
    }
  }

  if (activeTab.contentType === 'terminal') {
    const termTabs = state.tabsByWorktree[worktreeId] ?? []
    const term = termTabs.find((t) => t.id === activeTab.entityId)
    const sourceAgent = term?.launchAgent && isTuiAgent(term.launchAgent) ? term.launchAgent : null
    const capturedText = formatCachedPtyTranscript(term?.ptyId)
    if (!capturedText.trim()) {
      return null
    }
    return {
      source: {
        sourceKind: 'chat',
        sourceAgent,
        sourceTitle,
        sourceWorkingDirectory: workspacePath || null,
        capturedText
      },
      worktreeId,
      groupId: activeTab.groupId,
      workspacePath,
      initialCwd: workspacePath,
      launchSource: 'native_chat'
    }
  }

  return null
}

export async function handoverActiveStudioSessionToAgent(
  targetAgent: TuiAgent,
  mode: AgentSessionContinuationContextMode = 'focused'
): Promise<boolean> {
  const ui = getStudioUiState()
  const request = await prepareActiveStudioContinuationRequest()
  const prompt = request ? buildAgentSessionContinuationPrompt(request.source, mode) : null

  if (!prompt) {
    const launched = launchStudioCliConversation({
      agent: targetAgent,
      worktreeId: request?.worktreeId ?? useAppStore.getState().activeWorktreeId,
      permission: ui.draftPermission
    })
    if (launched) {
      toast.success(
        translate('studio.handover.switchedBlank', 'Switched conversation to {{agent}}', {
          agent: getAgentLabel(targetAgent)
        })
      )
    }
    return launched
  }

  const launched = launchStudioCliConversation({
    agent: targetAgent,
    prompt,
    worktreeId: request?.worktreeId ?? null,
    permission: ui.draftPermission
  })
  if (launched) {
    toast.success(
      translate('studio.handover.continuedInAgent', 'Continuing session with {{agent}}', {
        agent: getAgentLabel(targetAgent)
      })
    )
  }
  return launched
}

export async function openActiveStudioHandoverDialog(): Promise<void> {
  const request = await prepareActiveStudioContinuationRequest()
  if (!request || !buildAgentSessionContinuationPrompt(request.source, 'focused')) {
    toast.error(
      translate(
        'components.agentSessionContinuation.noContext',
        'No session context is available to continue in a new session.'
      )
    )
    return
  }
  openStudioContinuationDialog(request)
}
