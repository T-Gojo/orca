import type {
  ProviderRateLimits,
  UsageReadingAccount
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isCodexUsageSignInRequired } from '../../../shared/agent-accounts/codex/codex-auth-errors'

/** A host login's slot; a null id is System default, a reading of the real home. */
export function hostUsageReadingAccount(accountId: string | null): UsageReadingAccount {
  return { accountId, runtime: 'host', wslDistro: null }
}

/** Names the account slot on a successful reading of its own login; every result names the attempt. */
export function withUsageReadingAccount(
  limits: ProviderRateLimits,
  readingAccount: UsageReadingAccount | undefined
): ProviderRateLimits {
  if (!readingAccount) {
    return limits
  }
  const authFailureAccount =
    readingAccount.accountId !== null &&
    limits.provider === 'codex' &&
    limits.status === 'error' &&
    isCodexUsageSignInRequired(limits)
      ? { ...readingAccount, accountId: readingAccount.accountId }
      : undefined
  return {
    ...limits,
    usageMetadata: {
      ...limits.usageMetadata,
      attemptedAccount: readingAccount,
      ...(limits.status === 'ok' ? { readingAccount } : {}),
      ...(authFailureAccount ? { authFailureAccount } : {})
    }
  }
}
