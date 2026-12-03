import type {
  ProviderRateLimits,
  RateLimitRuntimeTarget
} from '../../shared/agent-usage/rate-limits/rate-limit-types'
import type { AntigravityHeadlessConfig } from '../../shared/agent-accounts/antigravity/antigravity-delegation-mode'
import {
  getAntigravityHeadlessConfig,
  resolvePinnedAntigravityAccount
} from '../antigravity/antigravity-headless-mode'
import type { SavedAccountsReader, SavedAccountsSnapshot } from './saved-account-usage'

/** Fork: in headless mode, restrict Antigravity saved-account quota reads to ONLY the pinned account (FORK.md §17). */
export function filterAntigravityAccountsForUsage(
  snapshot: SavedAccountsSnapshot,
  config: AntigravityHeadlessConfig = getAntigravityHeadlessConfig()
): SavedAccountsSnapshot {
  if (config.delegationMode !== 'headless') {
    return snapshot
  }
  const pinned = resolvePinnedAntigravityAccount(config.headlessAccount, snapshot.accounts)
  if (pinned.kind !== 'vault') {
    return { activeAccountId: null, accounts: [] }
  }
  const match = snapshot.accounts.find((account) => account.id === pinned.id)
  return {
    activeAccountId: match ? match.id : null,
    accounts: match ? [match] : []
  }
}

/** Fork: in headless mode, refuse to probe any Antigravity vault account other than the pinned one. */
export function isAntigravityAccountProbeAllowed(
  accountId: string,
  accounts: readonly { id: string; email: string | null }[],
  config: AntigravityHeadlessConfig = getAntigravityHeadlessConfig()
): boolean {
  if (config.delegationMode !== 'headless') {
    return true
  }
  const pinned = resolvePinnedAntigravityAccount(config.headlessAccount, accounts)
  return pinned.kind === 'vault' && pinned.id === accountId
}

/**
 * Fork: chooses what `agy -p /usage` probes on the host:
 * - `orca` mode: active host login + all inactive vault accounts (existing behavior).
 * - `headless` + `system`: ONLY the system `~/.gemini` login, never vault probe homes.
 * - `headless` + pinned vault account: ONLY that single pinned vault account, never `~/.gemini` or other vault accounts.
 */
export async function fetchAntigravityUsageForMode(args: {
  target: RateLimitRuntimeTarget
  fetchSystem: () => Promise<ProviderRateLimits>
  track: (
    read: SavedAccountsReader | null,
    fetch: () => Promise<ProviderRateLimits>,
    force: boolean
  ) => Promise<ProviderRateLimits>
  accountsReader: SavedAccountsReader | null
  probeAccount: ((accountId: string) => Promise<ProviderRateLimits | null>) | null
  force: boolean
  config?: AntigravityHeadlessConfig
}): Promise<ProviderRateLimits> {
  const config = args.config ?? getAntigravityHeadlessConfig()
  if (args.target.runtime !== 'host') {
    return args.fetchSystem()
  }
  if (config.delegationMode !== 'headless') {
    return args.track(args.accountsReader, args.fetchSystem, args.force)
  }
  if (config.headlessAccount.trim().toLowerCase() === 'system') {
    return args.fetchSystem()
  }
  const snapshot = args.accountsReader ? await args.accountsReader().catch(() => null) : null
  const pinned = snapshot?.accounts[0]
  if (!pinned || !args.probeAccount) {
    return {
      provider: 'antigravity',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: `Pinned Antigravity headless account "${config.headlessAccount}" was not found in Orca.`,
      status: 'unavailable',
      usageMetadata: {
        source: 'cli',
        attemptedSources: ['cli'],
        failureKind: 'missing-credentials'
      }
    }
  }
  const probe = args.probeAccount
  return args.track(
    args.accountsReader,
    async () => {
      const reading = await probe(pinned.id)
      return (
        reading ?? {
          provider: 'antigravity',
          session: null,
          weekly: null,
          updatedAt: Date.now(),
          error: `Could not read quota for pinned Antigravity account "${pinned.email ?? pinned.id}".`,
          status: 'unavailable',
          usageMetadata: {
            source: 'cli',
            attemptedSources: ['cli'],
            failureKind: 'usage-unavailable'
          }
        }
      )
    },
    args.force
  )
}
