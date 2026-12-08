import type {
  ProviderRateLimits,
  RateLimitState,
  SavedAccountUsage
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  buildUsageRosterAccounts,
  type UsageRosterAccountSettings
} from '../status-bar/usage/usage-roster-accounts'
import { isUsageProviderHidden } from '../status-bar/composition/usage-provider-connection'

export type AccountLimitRow = {
  provider: ProviderRateLimits['provider']
  key: string
  label: string
  active: boolean
  limits: ProviderRateLimits | null
}

type SingleAccountProvider = Exclude<
  ProviderRateLimits['provider'],
  // Fork: saved accounts (FORK.md §7/§11).
  'claude' | 'codex' | 'antigravity' | 'kiro' | 'mistral' | 'opencode-go'
>

const SINGLE_ACCOUNT_PROVIDERS: readonly {
  provider: SingleAccountProvider
  read: (state: RateLimitState) => ProviderRateLimits | null
}[] = [
  { provider: 'grok', read: (state) => state.grok },
  { provider: 'cursor', read: (state) => state.cursor },
  { provider: 'kimi', read: (state) => state.kimi },
  { provider: 'minimax', read: (state) => state.minimax },
  { provider: 'zcode', read: (state) => state.zcode }
]

// Why: an unconfigured provider only reports "unavailable"; listing it would read as a failure.
function isConfigured(limits: ProviderRateLimits | null): limits is ProviderRateLimits {
  return limits !== null && limits.status !== 'unavailable' && limits.status !== 'idle'
}

function orderActiveFirst(rows: AccountLimitRow[]): AccountLimitRow[] {
  const active = rows.filter((row) => row.active)
  const inactive = rows.filter((row) => !row.active)
  return [...active, ...inactive]
}

function liveAccountLabel(
  live: ProviderRateLimits,
  labels: { systemDefault: string; savedAccount: string }
): string {
  const email = live.usageMetadata?.account?.email?.trim()
  return email ? email : labels.systemDefault
}

function savedAccountRows(
  provider: 'antigravity' | 'kiro' | 'mistral' | 'opencode-go',
  saved: SavedAccountUsage[] | undefined,
  live: ProviderRateLimits | null,
  labels: { systemDefault: string; savedAccount: string }
): AccountLimitRow[] {
  const hasLiveCliLogin =
    isConfigured(live) && (live.status === 'ok' || live.usageMetadata?.account !== undefined)
  if (saved && saved.length > 0) {
    const mapped = saved.map((account) => ({
      provider,
      key: account.accountId,
      label: account.email ?? labels.savedAccount,
      active: account.active,
      limits: account.rateLimits
    }))
    if (!mapped.some((row) => row.active) && hasLiveCliLogin && live) {
      return [
        {
          provider,
          key: 'active',
          label: liveAccountLabel(live, labels),
          active: true,
          limits: live
        },
        ...mapped
      ]
    }
    return orderActiveFirst(mapped)
  }
  return isConfigured(live)
    ? [
        {
          provider,
          key: 'active',
          label: liveAccountLabel(live, labels),
          active: true,
          limits: live
        }
      ]
    : []
}

function activeLabel(
  accounts: readonly { id: string; email: string }[],
  activeId: string | null | undefined,
  fallback: string
): string {
  return accounts.find((account) => account.id === activeId)?.email ?? fallback
}

/** Every provider's plan limits, one row per saved account, in one list. */
export function buildAccountLimitRows(
  settings: UsageRosterAccountSettings | null | undefined,
  rateLimits: RateLimitState,
  labels: { systemDefault: string; savedAccount: string },
  disabledAgents?: Iterable<unknown> | null
): AccountLimitRow[] {
  return collectAccountLimitRows(settings, rateLimits, labels).filter(
    (row) => !isUsageProviderHidden(row.provider, row.limits, disabledAgents)
  )
}

function collectAccountLimitRows(
  settings: UsageRosterAccountSettings | null | undefined,
  rateLimits: RateLimitState,
  labels: { systemDefault: string; savedAccount: string }
): AccountLimitRow[] {
  const roster = buildUsageRosterAccounts(settings, rateLimits, labels.systemDefault)
  const rows: AccountLimitRow[] = []
  for (const provider of ['claude', 'codex'] as const) {
    const accounts = roster[provider]
    if (accounts) {
      rows.push(
        ...accounts.map((account) => ({
          provider,
          key: account.key,
          label: account.label,
          active: account.active,
          limits: account.limits
        }))
      )
      continue
    }
    const live = rateLimits[provider]
    if (isConfigured(live)) {
      const label =
        provider === 'claude'
          ? activeLabel(
              settings?.claudeManagedAccounts ?? [],
              settings?.activeClaudeManagedAccountIdsByRuntime?.host ??
                settings?.activeClaudeManagedAccountId,
              labels.systemDefault
            )
          : activeLabel(
              settings?.codexManagedAccounts ?? [],
              settings?.activeCodexManagedAccountIdsByRuntime?.host ??
                settings?.activeCodexManagedAccountId,
              labels.systemDefault
            )
      rows.push({ provider, key: 'active', label, active: true, limits: live })
    }
  }
  rows.push(
    ...savedAccountRows(
      'antigravity',
      rateLimits.antigravityAccounts,
      rateLimits.antigravity,
      labels
    ),
    ...savedAccountRows('kiro', rateLimits.kiroAccounts, rateLimits.kiro, labels),
    // Fork: Mistral Vibe has no live provider meter; its saved accounts carry the readings (FORK.md §7).
    ...savedAccountRows('mistral', rateLimits.mistralAccounts, null, labels),
    // Fork (FORK.md §11): OpenCode rows come per saved account, with the live meter as fallback.
    ...savedAccountRows('opencode-go', rateLimits.openCodeAccounts, rateLimits.opencodeGo, labels)
  )
  for (const { provider, read } of SINGLE_ACCOUNT_PROVIDERS) {
    const live = read(rateLimits)
    if (isConfigured(live)) {
      rows.push({ provider, key: 'active', label: labels.savedAccount, active: true, limits: live })
    }
  }
  return rows
}
