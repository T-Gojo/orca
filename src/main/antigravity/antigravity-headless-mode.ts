import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import {
  resolveAntigravityHeadlessConfig,
  type AntigravityHeadlessConfig
} from '../../shared/agent-accounts/antigravity/antigravity-delegation-mode'

export type AntigravityHeadlessSettingsReader = () => Partial<GlobalSettings> | null | undefined

let settingsReader: AntigravityHeadlessSettingsReader | null = null

/** Fork: wired during host startup so main-process Antigravity paths honor antigravity.delegationMode. */
export function setAntigravityHeadlessSettingsReader(
  reader: AntigravityHeadlessSettingsReader | null
): void {
  settingsReader = reader
}

export function getAntigravityHeadlessConfig(): AntigravityHeadlessConfig {
  return resolveAntigravityHeadlessConfig(settingsReader?.())
}

export function isAntigravityHeadlessMode(): boolean {
  return getAntigravityHeadlessConfig().delegationMode === 'headless'
}

export type PinnedAntigravityAccountResolution =
  | { kind: 'system'; configured: 'system' }
  | { kind: 'vault'; configured: string; id: string; email: string | null }
  | { kind: 'missing'; configured: string }

/** Matches `antigravity.headlessAccount` against `'system'` or Orca's saved Antigravity accounts. */
export function resolvePinnedAntigravityAccount(
  configured: string,
  accounts: readonly { id: string; email: string | null }[]
): PinnedAntigravityAccountResolution {
  const trimmed = configured.trim()
  if (!trimmed || trimmed.toLowerCase() === 'system') {
    return { kind: 'system', configured: 'system' }
  }
  const wanted = trimmed.toLowerCase()
  const match =
    accounts.find((account) => account.id === trimmed) ??
    accounts.find((account) => account.email?.toLowerCase() === wanted)
  if (!match) {
    return { kind: 'missing', configured: trimmed }
  }
  return { kind: 'vault', configured: trimmed, id: match.id, email: match.email }
}
