// Fork (FORK.md §10): Vibe's `turn_failed` notification carries only the provider's error text.
import type { AgentTurnFailure } from '../../../agent-status/lifecycle/main-agent-status'

/** Vibe 3.1's 429 wording plus its no-credit and quota wordings; a run's own `--max-price` budget is not one. */
const USAGE_LIMIT_WORDS =
  /rate limits? exceeded|too many requests|(?:status|http|code|error)\D{0,8}429\b|usage limit|no credits? left|out of credits?|insufficient (?:credits?|balance)|quota exceeded|exceeded your (?:current )?quota/i
const AUTH_WORDS = /invalid api key|unauthori[sz]ed|\b401\b/i
const NOTIFICATION_PREFIX = /^Vibe's turn failed:\s*/

export const MISTRAL_VIBE_USAGE_LIMIT_ERROR = 'rate_limit'

export function mistralVibeTurnFailure(message: string): AgentTurnFailure {
  const text = message.replace(NOTIFICATION_PREFIX, '').trim()
  const error = USAGE_LIMIT_WORDS.test(text)
    ? MISTRAL_VIBE_USAGE_LIMIT_ERROR
    : AUTH_WORDS.test(text)
      ? 'authentication_failed'
      : 'provider_error'
  return { error, ...(text ? { message: text } : {}) }
}
