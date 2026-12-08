import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { getAntigravityAccountService } from '../antigravity/native-account-host'
import { readKiroCliWhoamiEmail } from '../kiro/kiro-cli-whoami'
import { getKiroAccountService } from '../kiro/kiro-account-host'
import { getMistralAccountService } from '../mistral/mistral-account-host' // Fork: (FORK.md §10).
import { probeAntigravityAccountUsage } from './antigravity-account-usage-probe'
// Fork: Antigravity headless mode restricts quota probes to the single pinned account (FORK.md §17).
import {
  filterAntigravityAccountsForUsage,
  isAntigravityAccountProbeAllowed
} from './antigravity-headless-usage-probe'
import { probeKiroAccountUsage } from './kiro-account-usage-probe'
import { probeMistralAccountUsage } from './mistral-account-usage-probe' // Fork: (FORK.md §10).
import { getManagedDataAccountService } from '../managed-data-accounts/service' // Fork: (FORK.md §8).
import { probeOpenCodeAccountUsage } from './opencode-account-usage-probe' // Fork: (FORK.md §8).
import type { RateLimitService } from './service/rate-limit-service'

/** Fork: reads each saved Kiro/Antigravity/Mistral account's usage without switching the CLI's login. */
export function wireSavedAccountUsage(rateLimits: RateLimitService): void {
  let cachedKiroWhoami: { email: string | null; expiresAt: number } | null = null
  const resolveFallbackKiroWhoamiEmail = async (): Promise<string | null> => {
    const now = Date.now()
    if (cachedKiroWhoami && cachedKiroWhoami.expiresAt > now) {
      return cachedKiroWhoami.email
    }
    const email = await readKiroCliWhoamiEmail()
    cachedKiroWhoami = { email, expiresAt: now + 60_000 }
    return email
  }
  rateLimits.setAntigravityAccountsReader(async () => {
    const state = await (await getAntigravityAccountService({ runtime: 'host' })).listAccounts()
    return filterAntigravityAccountsForUsage({
      activeAccountId: state.activeAccountId,
      accounts: state.accounts.map((account) => ({ id: account.id, email: account.email }))
    })
  })
  rateLimits.setAntigravityAccountUsageProbe(async (accountId) => {
    const service = await getAntigravityAccountService({ runtime: 'host' })
    const state = await service.listAccounts()
    if (!isAntigravityAccountProbeAllowed(accountId, state.accounts)) {
      return null
    }
    return probeAntigravityAccountUsage(accountId, {
      logins: {
        read: (id) => service.readSavedCredential(id),
        update: (id, previous, next) => service.updateSavedCredential(id, previous, next)
      },
      probeRoot: join(getAppEnvironment().getPath('userData'), 'antigravity-accounts', 'probe')
    })
  })
  rateLimits.setKiroAccountsReader(async () => {
    const state = await getKiroAccountService().listAccounts()
    const currentEmail = state.currentAccount
      ? (state.currentAccount.email ?? (await resolveFallbackKiroWhoamiEmail()))
      : null
    return {
      activeAccountId: state.activeAccountId,
      currentLogin: state.currentAccount
        ? {
            email: currentEmail,
            authProvenance: state.currentAccount.userId
          }
        : null,
      accounts: state.accounts.map((account) => ({
        id: account.id,
        email: account.email,
        authProvenance: account.userId
      }))
    }
  })
  rateLimits.setKiroAccountUsageProbe((accountId) => {
    const service = getKiroAccountService()
    return probeKiroAccountUsage(accountId, {
      read: (id) => service.readSavedLogin(id),
      update: (id, previous, next) => service.updateSavedLogin(id, previous, next)
    })
  })
  // Fork: Mistral Vibe accounts are probed with their own saved API keys (FORK.md §10).
  rateLimits.setMistralAccountsReader(async () => {
    const state = await getMistralAccountService().listAccounts()
    return {
      activeAccountId: state.currentAccount
        ? (state.accounts.find(
            (account) => account.keyFingerprint === state.currentAccount?.keyFingerprint
          )?.id ?? null)
        : null,
      accounts: state.accounts.map((account) => ({
        id: account.id,
        email: account.customer
      }))
    }
  })
  rateLimits.setMistralAccountUsageProbe((accountId) => {
    const service = getMistralAccountService()
    return probeMistralAccountUsage(accountId, {
      read: (id) => service.readAccountApiKey(id),
      // A Mistral API key never rotates; the update exists only for shape parity with Kiro's probe.
      update: async () => {}
    })
  })
  // Fork: OpenCode managed accounts are upstream's own; each is probed with its own data-home env (FORK.md §8).
  rateLimits.setOpenCodeAccountsReader(async () => {
    const state = getManagedDataAccountService().list('opencode')
    return {
      activeAccountId: state.activeAccountId,
      accounts: state.accounts.map((account) => ({ id: account.id, email: account.label }))
    }
  })
  rateLimits.setOpenCodeAccountUsageProbe((accountId) => probeOpenCodeAccountUsage(accountId))
}
