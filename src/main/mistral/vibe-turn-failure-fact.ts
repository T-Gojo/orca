// Fork (FORK.md §10): the typed failure a Vibe worker's `turn_failed` hook reported.
import type { AgentTurnFailure } from '../../shared/agent-status/lifecycle/main-agent-status'
import {
  agentSessionFailureFact,
  providerDiagnostic,
  type AgentSessionFailureFact
} from '../../shared/agent-session/failures/agent-session-failure'
import { MISTRAL_VIBE_USAGE_LIMIT_ERROR } from '../../shared/agent-hook-listener/providers/mistral-vibe/mistral-vibe-turn-failure'

/** usageLimitReached is what sends the coordinator to another saved Vibe account. */
export function mistralVibeStopFailureFact(
  failure: AgentTurnFailure | undefined
): AgentSessionFailureFact | null {
  if (!failure) {
    return null
  }
  const detail = providerDiagnostic(failure.message ?? '', 'person')
  return agentSessionFailureFact(
    failure.error === MISTRAL_VIBE_USAGE_LIMIT_ERROR
      ? 'usageLimitReached'
      : 'providerResponseFailed',
    { detail }
  )
}
