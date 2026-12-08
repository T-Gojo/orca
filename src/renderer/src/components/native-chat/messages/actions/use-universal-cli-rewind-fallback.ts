import { useCallback, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionHistoryResult } from '../../../../../../shared/agent-session/agent-session-wire'
import { projectStructuredAgentSessionMessages } from '../../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ConfirmationDialogContextValue } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { launchStudioCliConversation } from '@/components/studio/studio-cli-launch'
import { getStudioUiState } from '@/components/studio/studio-ui-store'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { useAppStore } from '@/store/index'
import type { NativeChatRewindSurface } from './use-native-chat-rewind-host'

// Fork: universal CLI rewind fallback for ACP & other CLIs without native protocol rollback (Antigravity, Gemini, Kiro, Mistral Vibe, Copilot, OpenCode).

function extractMessagePlainText(blocks: NativeChatMessage['blocks']): string {
  return blocks
    .flatMap((b) => (b.type === 'text' ? [b.text] : []))
    .join('\n')
    .trim()
}

function buildPriorTurnsRewindDraft(
  priorTurns: readonly { role: string; text: string }[],
  rewoundPrompt: string
): string {
  if (priorTurns.length === 0) {
    return rewoundPrompt
  }
  const summaryLines: string[] = ['<conversation_context_before_rewind>']
  const recent = priorTurns.slice(-12)
  for (const entry of recent) {
    const speaker = entry.role === 'user' ? 'User' : 'Assistant'
    const clipped = entry.text.length > 900 ? `${entry.text.slice(0, 900)}…` : entry.text
    summaryLines.push(`[${speaker}]: ${clipped}`)
  }
  summaryLines.push('</conversation_context_before_rewind>', '', rewoundPrompt)
  return summaryLines.join('\n')
}

async function runUniversalCliRewind(args: {
  sessionId: string
  tabId: string
  worktreeId: string
  agent: AgentType
  target: RuntimeClientTarget
  itemId: string
  setPending: (pending: boolean) => void
}): Promise<void> {
  if (!isTuiAgent(args.agent)) {
    return
  }
  args.setPending(true)
  try {
    const history = await callStructuredAgentSession<AgentSessionHistoryResult>(
      args.target,
      'agentSession.history',
      { sessionId: args.sessionId, direction: 'tail', limit: 200 }
    ).catch(() => null)

    const projected =
      history && history.ok
        ? projectStructuredAgentSessionMessages(history.page.items, [], history.page.submissions)
        : []

    const cutIndex = projected.findIndex((msg) => msg.id === args.itemId)
    const targetMsg =
      cutIndex !== -1 ? projected[cutIndex] : projected.findLast((msg) => msg.role === 'user')

    const rewoundPrompt = targetMsg ? extractMessagePlainText(targetMsg.blocks) : ''

    const priorMessages = (cutIndex > 0 ? projected.slice(0, cutIndex) : [])
      .filter((msg) => msg.role === 'user' || msg.role === 'assistant')
      .map((msg) => ({
        role: msg.role,
        text: extractMessagePlainText(msg.blocks)
      }))
      .filter((entry) => entry.text.length > 0)

    const draftPrompt = buildPriorTurnsRewindDraft(priorMessages, rewoundPrompt)
    const existingTab = useAppStore.getState().getTab(args.tabId)
    const customLabel = existingTab?.customLabel ?? null
    const ui = getStudioUiState()

    const launched = launchStudioCliConversation({
      agent: args.agent,
      worktreeId: args.worktreeId,
      permission: ui.draftPermission,
      ...(draftPrompt ? { prompt: draftPrompt, promptDelivery: 'draft' } : {})
    })

    if (!launched) {
      toast.error(translate('studio.rewind.failed', 'Could not rewind this CLI session.'))
      return
    }

    if (customLabel) {
      const nextActive = useAppStore.getState().getActiveTab(args.worktreeId)
      if (nextActive && nextActive.id !== args.tabId) {
        useAppStore.getState().setTabCustomLabel(nextActive.id, customLabel)
      }
    }

    useAppStore.getState().closeUnifiedTab(args.tabId, { recordInteraction: true })
    toast.message(
      translate(
        'studio.rewind.completed',
        'Rewound to selected turn. Edit your prompt below to resend.'
      )
    )
  } finally {
    args.setPending(false)
  }
}

export function useUniversalCliRewindFallback(input: {
  enabled: boolean
  sessionId: string
  tabId: string
  worktreeId: string | null
  agent: AgentType
  target: RuntimeClientTarget
}): NativeChatRewindSurface | undefined {
  const [pending, setPending] = useState(false)
  const t = useTranslate()

  const request = useCallback(
    async (itemId: string, confirm: ConfirmationDialogContextValue) => {
      if (!input.worktreeId || pending) {
        return
      }
      const ok = await confirm({
        title: t('components.native-chat.rewind.title', 'Rewind to here?'),
        description: t(
          'components.native-chat.rewind.confirmation',
          'Discard this message and everything after it? The message returns to the composer so you can edit and resend it. File changes on disk are kept.'
        ),
        confirmLabel: t('components.native-chat.rewind.confirm', 'Rewind'),
        cancelLabel: t('components.native-chat.rewind.cancel', 'Cancel'),
        confirmVariant: 'destructive'
      })
      if (!ok) {
        return
      }
      await runUniversalCliRewind({
        sessionId: input.sessionId,
        tabId: input.tabId,
        worktreeId: input.worktreeId,
        agent: input.agent,
        target: input.target,
        itemId,
        setPending
      })
    },
    [input.agent, input.sessionId, input.tabId, input.target, input.worktreeId, pending, t]
  )

  return useMemo<NativeChatRewindSurface | undefined>(() => {
    if (!input.enabled || !input.worktreeId || !isTuiAgent(input.agent)) {
      return undefined
    }
    return {
      disabledReason: pending ? t('studio.rewind.inProgress', 'Rewinding conversation…') : null,
      request
    }
  }, [input.agent, input.enabled, input.worktreeId, pending, request, t])
}
