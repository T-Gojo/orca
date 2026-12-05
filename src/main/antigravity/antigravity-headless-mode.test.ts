import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveAntigravityHeadlessConfig } from '../../shared/agent-accounts/antigravity/antigravity-delegation-mode'
import {
  getAntigravityHeadlessConfig,
  isAntigravityHeadlessMode,
  setAntigravityHeadlessSettingsReader
} from './antigravity-headless-mode'
import { fetchGoogleIdentity } from './google-userinfo-identity'
import { ForkAntigravityAccountService } from './native-account-fork-service'
import { credential, harness } from './native-account-test-fixtures'
import {
  fetchAntigravityUsageForMode,
  filterAntigravityAccountsForUsage,
  isAntigravityAccountProbeAllowed
} from '../rate-limits/antigravity-headless-usage-probe'
import type { ProviderRateLimits } from '../../shared/agent-usage/rate-limits/rate-limit-types'

const mockFetch = vi.fn<typeof fetch>()
vi.mock('../network/http-client', () => ({
  getMainHttpClient: () => ({ fetch: mockFetch })
}))

const okLimits: ProviderRateLimits = {
  provider: 'antigravity',
  session: { usedPercent: 12, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: 20, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: 1_800_000_000_000,
  error: null,
  status: 'ok'
}

afterEach(() => {
  setAntigravityHeadlessSettingsReader(null)
  mockFetch.mockReset()
})

describe('Antigravity headless mode switch and direct-token guard', () => {
  it('defaults to visible terminal (orca) mode, pinned to system with max 2 parallel runs, and switches cleanly', () => {
    expect(resolveAntigravityHeadlessConfig(undefined)).toEqual({
      delegationMode: 'orca',
      headlessAccount: 'system',
      headlessMaxParallel: 2
    })
    expect(isAntigravityHeadlessMode()).toBe(false)

    setAntigravityHeadlessSettingsReader(() => ({
      antigravityDelegationMode: 'orca',
      antigravityHeadlessAccount: 'acc-1',
      antigravityHeadlessMaxParallel: 4
    }))
    expect(isAntigravityHeadlessMode()).toBe(false)
    expect(getAntigravityHeadlessConfig()).toEqual({
      delegationMode: 'orca',
      // A stored account choice is ignored: workers use the signed-in agy login.
      headlessAccount: 'system',
      headlessMaxParallel: 4
    })

    setAntigravityHeadlessSettingsReader(() => ({
      antigravityDelegationMode: 'headless',
      antigravityHeadlessAccount: 'acc-1',
      antigravityHeadlessMaxParallel: 3
    }))
    expect(isAntigravityHeadlessMode()).toBe(true)
    expect(getAntigravityHeadlessConfig().headlessMaxParallel).toBe(3)
  })

  it('disables Google userinfo OAuth calls in headless mode and restores them in orca mode', async () => {
    setAntigravityHeadlessSettingsReader(() => ({ antigravityDelegationMode: 'headless' }))
    await expect(fetchGoogleIdentity('secret-token')).rejects.toThrow(/headless mode/i)
    expect(mockFetch).not.toHaveBeenCalled()

    setAntigravityHeadlessSettingsReader(() => ({ antigravityDelegationMode: 'orca' }))
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ sub: 'sub-123', email: 'me@example.com', email_verified: true }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    const identity = await fetchGoogleIdentity('secret-token')
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(identity.email).toBe('me@example.com')
    expect(identity.subject).toBe('sub-123')
  })

  it('keeps ForkAntigravityAccountService off native OAuth reads in headless mode without altering vault data', async () => {
    const h = harness(credential('a'))
    // Seed vault in orca mode first.
    await h.service.addCurrentAccount()
    expect(h.getVault().accounts).toHaveLength(1)

    vi.mocked(h.backend.read).mockClear()
    const headlessService = new ForkAntigravityAccountService(
      h.store,
      h.backend,
      Date.now,
      h.lookupIdentity,
      undefined,
      () => true
    )

    const listed = await headlessService.listAccounts()
    expect(listed.accounts).toHaveLength(1)
    expect(listed.currentAccount).toBeNull()
    expect(h.backend.read).not.toHaveBeenCalled()
    expect(h.lookupIdentity).not.toHaveBeenCalled()
    expect(await headlessService.beginUsageRead()).toBeNull()
    await expect(headlessService.prepareForLaunch()).resolves.toBeUndefined()
    expect(h.backend.read).not.toHaveBeenCalled()
  })

  it('probes ONLY the pinned Antigravity account in headless mode, and all vault accounts in orca mode', async () => {
    const snapshot = {
      activeAccountId: 'acc-1',
      accounts: [
        { id: 'acc-1', email: 'one@example.com' },
        { id: 'acc-2', email: 'two@example.com' }
      ]
    }
    const systemConfig = {
      delegationMode: 'headless' as const,
      headlessAccount: 'system',
      headlessMaxParallel: 2
    }
    expect(filterAntigravityAccountsForUsage(snapshot, systemConfig)).toEqual({
      activeAccountId: null,
      accounts: []
    })
    expect(isAntigravityAccountProbeAllowed('acc-1', snapshot.accounts, systemConfig)).toBe(false)
    expect(isAntigravityAccountProbeAllowed('acc-2', snapshot.accounts, systemConfig)).toBe(false)

    const fetchSystem = vi.fn(async () => okLimits)
    const track = vi.fn(async (_r, fn: () => Promise<ProviderRateLimits>) => fn())
    const probeAccount = vi.fn(async () => okLimits)
    await fetchAntigravityUsageForMode({
      target: { runtime: 'host', wslDistro: null },
      fetchSystem,
      track,
      accountsReader: async () => filterAntigravityAccountsForUsage(snapshot, systemConfig),
      probeAccount,
      force: true,
      config: systemConfig
    })
    expect(fetchSystem).toHaveBeenCalledTimes(1)
    expect(track).not.toHaveBeenCalled()
    expect(probeAccount).not.toHaveBeenCalled()

    // Pinned to vault account acc-2: ONLY acc-2 is probed, never system or acc-1.
    const pinnedVaultConfig = {
      delegationMode: 'headless' as const,
      headlessAccount: 'two@example.com',
      headlessMaxParallel: 2
    }
    expect(filterAntigravityAccountsForUsage(snapshot, pinnedVaultConfig)).toEqual({
      activeAccountId: 'acc-2',
      accounts: [{ id: 'acc-2', email: 'two@example.com' }]
    })
    expect(isAntigravityAccountProbeAllowed('acc-1', snapshot.accounts, pinnedVaultConfig)).toBe(
      false
    )
    expect(isAntigravityAccountProbeAllowed('acc-2', snapshot.accounts, pinnedVaultConfig)).toBe(
      true
    )

    fetchSystem.mockClear()
    track.mockClear()
    probeAccount.mockClear()
    await fetchAntigravityUsageForMode({
      target: { runtime: 'host', wslDistro: null },
      fetchSystem,
      track,
      accountsReader: async () => filterAntigravityAccountsForUsage(snapshot, pinnedVaultConfig),
      probeAccount,
      force: true,
      config: pinnedVaultConfig
    })
    expect(fetchSystem).not.toHaveBeenCalled()
    expect(probeAccount).toHaveBeenCalledTimes(1)
    expect(probeAccount).toHaveBeenCalledWith('acc-2')

    // Orca mode restores all accounts.
    const orcaConfig = {
      delegationMode: 'orca' as const,
      headlessAccount: 'system',
      headlessMaxParallel: 2
    }
    expect(filterAntigravityAccountsForUsage(snapshot, orcaConfig)).toEqual(snapshot)
    expect(isAntigravityAccountProbeAllowed('acc-1', snapshot.accounts, orcaConfig)).toBe(true)
    expect(isAntigravityAccountProbeAllowed('acc-2', snapshot.accounts, orcaConfig)).toBe(true)
  })
})
