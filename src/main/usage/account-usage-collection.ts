import type {
  AccountSourceRollups,
  AccountUsageCollectRequest,
  AccountUsageProvider
} from '../../shared/account-usage-ledger-types'
import { getKiroAccountService } from '../kiro/kiro-account-host'
import { getAntigravityAccountService } from '../antigravity/native-account-host'
import { getMistralAccountService } from '../mistral/mistral-account-host' // Fork: (FORK.md §10).
import { AccountUsageLedger } from './account-usage-ledger'
import { setBeforeAccountSwitchHook } from './account-switch-usage-hook'
import type { LedgerSettings } from './account-usage-source-owners'

/** The usage backend refreshes the token stores (their rollups reach `record`) and reads kiro/agy logs. */
type BackendCollector = (request: AccountUsageCollectRequest) => Promise<AccountSourceRollups>

// Fork: defer initial background collection so lazy BackendSupervisor stays cold during startup.
const FIRST_COLLECTION_DELAY_MS = 5 * 60_000
const ACTIVITY_EARLY_COLLECTION_MIN_UPTIME_MS = 60_000
const MIN_COLLECTION_GAP_MS = 10 * 60_000
// Fork: the collection keeps running after this; waiting longer only made account switches time out.
const SWITCH_COLLECTION_TIMEOUT_MS = 2_500

let ledger: AccountUsageLedger | null = null
let collector: BackendCollector | null = null
let collecting: Promise<void> | null = null
let lastCollectedAt = 0
let installedAt = 0

async function collectThroughBackend(request: AccountUsageCollectRequest): Promise<void> {
  if (!ledger || !collector) {
    return
  }
  const installed = ledger
  const { kiro, antigravity, mistral } = await collector(request)
  if (request.only === undefined || request.only === 'kiro') {
    await installed.record('kiro', kiro)
  }
  if (request.only === undefined || request.only === 'antigravity') {
    await installed.record('antigravity', antigravity)
  }
  if (request.only === undefined || request.only === 'mistral') {
    // Fork: Mistral Vibe sessions (FORK.md §10).
    await installed.record('mistral', mistral)
  }
}

/** Read every agent's logs into the ledger; token stores report through the rollup listener. */
export function collectAccountUsage(
  options: { force?: boolean; only?: AccountUsageProvider } = {}
): Promise<void> {
  if (collecting && !options.only) {
    return collecting
  }
  const run = collectThroughBackend({ force: options.force ?? false, only: options.only })
    .then(() => {})
    .catch((error) => console.warn('[account-usage] Collection failed:', error))
  if (!options.only) {
    collecting = run.finally(() => {
      collecting = null
      lastCollectedAt = Date.now()
    })
    return collecting
  }
  return run
}

/**
 * Collects again when Orca is in use: after a usage scan or when a window regains focus, at most
 * once per gap. Why not a timer: an idle Orca has nothing new to credit. Scans the collection
 * itself starts land while it runs or within the gap, so they never chain another one.
 */
export function collectAccountUsageAfterActivity(): void {
  const now = Date.now()
  if (!ledger || collecting) {
    return
  }
  if (!lastCollectedAt) {
    if (!installedAt || now - installedAt < ACTIVITY_EARLY_COLLECTION_MIN_UPTIME_MS) {
      return
    }
  } else if (now - lastCollectedAt < MIN_COLLECTION_GAP_MS) {
    return
  }
  void collectAccountUsage()
}

/**
 * Credit what the signed-in account used before its login changes. Why: kiro-cli, agy and the
 * Codex runtime home hold one login, so later reads would charge the next account.
 */
export async function collectAccountUsageBeforeSwitch(
  provider: AccountUsageProvider
): Promise<void> {
  if (!ledger) {
    return
  }
  await Promise.race([
    collectAccountUsage({ force: true, only: provider }),
    new Promise<void>((resolve) => setTimeout(resolve, SWITCH_COLLECTION_TIMEOUT_MS).unref?.())
  ])
}

/** Desktop process only: one ledger fed by every agent, collected in the background. */
export function installAccountUsageLedger(
  getSettings: () => LedgerSettings,
  collect: BackendCollector
): AccountUsageLedger {
  collector = collect
  ledger = new AccountUsageLedger(getSettings, {
    kiro: async () => {
      const state = await getKiroAccountService().listAccounts()
      return {
        accounts: state.accounts,
        activeAccountId: state.activeAccountId,
        currentEmail: state.currentAccount?.email ?? null
      }
    },
    antigravity: async () => {
      const state = await (await getAntigravityAccountService({ runtime: 'host' })).listAccounts()
      return {
        accounts: state.accounts,
        activeAccountId: state.activeAccountId,
        currentEmail: state.currentAccount?.email ?? null
      }
    },
    // Fork: Mistral accounts are named by their organization; sessions carry the same ids (FORK.md §10).
    mistral: async () => {
      const state = await getMistralAccountService().listAccounts()
      return {
        accounts: state.accounts.map((account) => ({
          id: account.id,
          email: account.customer,
          organizationId: account.organizationId
        })),
        activeAccountId: state.currentAccount
          ? (state.accounts.find(
              (account) => account.keyFingerprint === state.currentAccount?.keyFingerprint
            )?.id ?? null)
          : null,
        currentEmail: state.currentAccount?.customer ?? null
      }
    }
  })
  setBeforeAccountSwitchHook(collectAccountUsageBeforeSwitch)
  installedAt = Date.now()
  setTimeout(() => {
    if (!lastCollectedAt && !collecting) {
      void collectAccountUsage()
    }
  }, FIRST_COLLECTION_DELAY_MS).unref()
  return ledger
}

export function getAccountUsageLedger(): AccountUsageLedger | null {
  return ledger
}
