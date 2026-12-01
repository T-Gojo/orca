// Fork (FORK.md §10): Mistral Vibe 2.21+ `~/.vibe/hooks.toml` events (payloads captured from Vibe 3.1.5).
import {
  normalizeAgentStatusPayload,
  type ParsedAgentStatusPayload
} from '../../../agent-status/contracts/agent-status-types'
import type { HookListenerState } from '../../listener-state'
import { resolvePrompt, resolveToolState } from '../../prompt-fields'
import { isNewTurnEvent } from '../../provider-event-routing'
import { readString } from '../../tool-input-preview'
import { extractMistralVibeToolFields } from './mistral-vibe-tool-fields'
import { mistralVibeTurnFailure } from './mistral-vibe-turn-failure'

/** Every hook type Orca installs; pre/post_agent are scoped to the main agent in hooks.toml. */
export const MISTRAL_VIBE_HOOK_EVENTS = [
  'pre_agent',
  'pre_tool',
  'post_tool',
  'post_agent',
  'notification',
  'session_end'
] as const

/** Notification types that end or pause the main turn; `turn_completed` only restates post_agent. */
export const MISTRAL_VIBE_NOTIFICATION_TYPES = [
  'approval_requested',
  'question_asked',
  'turn_failed'
] as const

function readState(
  eventName: unknown,
  notificationType: unknown
): 'working' | 'waiting' | 'done' | 'failed' | null {
  switch (eventName) {
    case 'pre_agent':
    case 'pre_tool':
    case 'post_tool':
      return 'working'
    case 'post_agent':
    case 'session_end':
      return 'done'
    case 'notification':
      if (notificationType === 'approval_requested' || notificationType === 'question_asked') {
        return 'waiting'
      }
      // post_agent never fires for a failed turn, so this is its only end.
      return notificationType === 'turn_failed' ? 'failed' : null
    // session_start fires lazily, just before the first prompt; done would flash idle mid-turn.
    default:
      return null
  }
}

export function normalizeMistralVibeEvent(
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>
): ParsedAgentStatusPayload | null {
  const stateName = readState(eventName, hookPayload.notification_type)
  if (!stateName) {
    return null
  }
  const resetOnNewTurn = isNewTurnEvent('mistral-vibe', eventName)
  const update = extractMistralVibeToolFields(eventName, hookPayload)
  if (
    stateName !== 'working' &&
    stateName !== 'waiting' &&
    update.lastAssistantMessage === undefined &&
    state.lastToolByPaneKey.get(paneKey)?.lastAssistantMessageIsToolOutput
  ) {
    update.clearLastAssistantMessage = true
  }
  const snapshot = resolveToolState(state, paneKey, update, { resetOnNewTurn })
  const failureMessage = stateName === 'failed' ? readString(hookPayload, 'message') : undefined
  return normalizeAgentStatusPayload({
    state: stateName === 'failed' ? 'done' : stateName,
    // A notification's `message` is Vibe's own status text, never the user's prompt.
    prompt: resolvePrompt(state, paneKey, eventName === 'notification' ? '' : promptText, {
      resetOnNewTurn
    }),
    agentType: 'mistral-vibe',
    toolName: snapshot.toolName,
    toolInput: snapshot.toolInput,
    lastAssistantMessage: snapshot.lastAssistantMessage,
    lastAssistantMessageIsToolOutput: snapshot.lastAssistantMessageIsToolOutput,
    mainAgent:
      stateName === 'failed'
        ? {
            state: 'done',
            outcome: 'failure',
            failure: mistralVibeTurnFailure(failureMessage ?? ''),
            stateStartedAt: Date.now()
          }
        : undefined
  })
}
