import type { GlobalSettings } from '../../settings/global-settings-types'

/** Fork: Antigravity delegation execution mode (FORK.md §17).
 *  `headless`: run unmodified `agy -p` on one pinned account, no rotation, no direct OAuth token calls.
 *  `orca`: multi-account TUI/overlay-home/vault behavior. */
export const ANTIGRAVITY_DELEGATION_MODES = ['headless', 'orca'] as const
export type AntigravityDelegationMode = (typeof ANTIGRAVITY_DELEGATION_MODES)[number]

export const DEFAULT_ANTIGRAVITY_DELEGATION_MODE: AntigravityDelegationMode = 'headless'
export const DEFAULT_ANTIGRAVITY_HEADLESS_ACCOUNT = 'system'
export const DEFAULT_ANTIGRAVITY_HEADLESS_MAX_PARALLEL = 2
export const ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN = 1
export const ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX = 16

export type AntigravityHeadlessSettingsFields = {
  /** Fork: 'headless' runs unmodified `agy -p` on one pinned account; 'orca' restores multi-account mode. */
  antigravityDelegationMode?: AntigravityDelegationMode
  /** Fork: pinned Antigravity account in headless mode ('system' for ~/.gemini, or a saved vault account id/email). */
  antigravityHeadlessAccount?: string
  /** Fork: max concurrent headless `agy -p` worker processes on the pinned account (default 2). */
  antigravityHeadlessMaxParallel?: number
}

export type AntigravityHeadlessConfig = {
  delegationMode: AntigravityDelegationMode
  headlessAccount: string
  headlessMaxParallel: number
}

export function isAntigravityDelegationMode(value: unknown): value is AntigravityDelegationMode {
  return value === 'headless' || value === 'orca'
}

export function resolveAntigravityDelegationMode(value: unknown): AntigravityDelegationMode {
  return value === 'orca' ? 'orca' : DEFAULT_ANTIGRAVITY_DELEGATION_MODE
}

export function resolveAntigravityHeadlessAccount(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_ANTIGRAVITY_HEADLESS_ACCOUNT
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : DEFAULT_ANTIGRAVITY_HEADLESS_ACCOUNT
}

export function resolveAntigravityHeadlessMaxParallel(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ANTIGRAVITY_HEADLESS_MAX_PARALLEL
  }
  const rounded = Math.trunc(value)
  if (rounded < ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN) {
    return ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN
  }
  if (rounded > ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX) {
    return ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX
  }
  return rounded
}

export function resolveAntigravityHeadlessConfig(
  settings?: Pick<
    Partial<GlobalSettings>,
    'antigravityDelegationMode' | 'antigravityHeadlessAccount' | 'antigravityHeadlessMaxParallel'
  > | null
): AntigravityHeadlessConfig {
  return {
    delegationMode: resolveAntigravityDelegationMode(settings?.antigravityDelegationMode),
    headlessAccount: resolveAntigravityHeadlessAccount(settings?.antigravityHeadlessAccount),
    headlessMaxParallel: resolveAntigravityHeadlessMaxParallel(
      settings?.antigravityHeadlessMaxParallel
    )
  }
}
