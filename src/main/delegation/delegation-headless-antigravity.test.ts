import { describe, expect, it } from 'vitest'
import type {
  DelegationAccountUsage,
  DelegationPreferences,
  DelegationUsageWindow
} from '../../shared/delegation/delegation-types'
import { antigravityHeadlessRows } from './delegation-usage'
import { routeDelegation } from './delegation-route'
import { buildDelegationAdvice } from './delegation-advice'

const HOUR = 60 * 60 * 1000
const NOW = 1_800_000_000_000

const preferences: DelegationPreferences = {
  agentOrder: ['antigravity', 'kiro', 'codex', 'claude'],
  models: { antigravity: 'gemini-2.5-flash' },
  maxUsedPercent: 90,
  kinds: {},
  profiles: {
    antigravity: { tier: 'light', note: 'Gemini Flash' },
    kiro: { tier: 'standard', note: 'Kiro' },
    codex: { tier: 'strong', note: 'OpenAI Codex' },
    claude: { tier: 'strong', note: 'Claude Code' }
  },
  autoDelegation: { enabled: true, ownUsedPercent: 70 }
}

function weekly(usedPercent: number, resetsInHours = 48): DelegationUsageWindow {
  return { name: 'weekly', usedPercent, resetsAt: NOW + resetsInHours * HOUR }
}

function account(
  agent: DelegationAccountUsage['agent'],
  accountId: string | null,
  label: string | null,
  windows: DelegationUsageWindow[],
  available = true
): DelegationAccountUsage {
  return {
    agent,
    accountId,
    label,
    active: accountId === null,
    usedPercent: windows.length ? Math.max(...windows.map((w) => w.usedPercent)) : null,
    windows,
    readAt: NOW,
    error: null,
    available
  }
}

describe('Antigravity headless-only delegation routing and brief', () => {
  it('exposes only the pinned Antigravity account in headless usage rows', () => {
    const saved = [
      { id: 'acc-1', email: 'one@example.com' },
      { id: 'acc-2', email: 'two@example.com' }
    ]
    const systemRows = antigravityHeadlessRows(
      saved,
      {
        antigravity: {
          provider: 'antigravity',
          session: { usedPercent: 15, windowMinutes: 300, resetsAt: null, resetDescription: null },
          weekly: null,
          updatedAt: NOW,
          error: null,
          status: 'ok'
        },
        antigravityAccounts: []
      },
      'system',
      90
    )
    expect(systemRows).toHaveLength(1)
    expect(systemRows[0]).toMatchObject({
      agent: 'antigravity',
      accountId: null,
      label: 'system',
      usedPercent: 15,
      available: true
    })

    const vaultRows = antigravityHeadlessRows(
      saved,
      {
        antigravity: null,
        antigravityAccounts: [
          {
            accountId: 'acc-2',
            email: 'two@example.com',
            active: false,
            rateLimits: {
              provider: 'antigravity',
              session: {
                usedPercent: 40,
                windowMinutes: 300,
                resetsAt: null,
                resetDescription: null
              },
              weekly: null,
              updatedAt: NOW,
              error: null,
              status: 'ok'
            }
          }
        ]
      },
      'two@example.com',
      90
    )
    expect(vaultRows).toHaveLength(1)
    expect(vaultRows[0]).toMatchObject({
      agent: 'antigravity',
      accountId: 'acc-2',
      label: 'two@example.com',
      usedPercent: 40,
      available: true
    })
  })

  it('never rotates to another Antigravity account in headless mode, and falls back to another tier when pinned is exhausted', () => {
    const usage: DelegationAccountUsage[] = [
      account('antigravity', null, 'system', [weekly(98)], false),
      account('antigravity', 'vault-a', 'a@example.com', [weekly(5)], true),
      account('antigravity', 'vault-b', 'b@example.com', [weekly(10)], true),
      account('kiro', 'kiro-1', 'kiro@example.com', [weekly(20)], true),
      account('codex', null, 'System default', [weekly(25)], true)
    ]

    // Headless pinned to system (exhausted): must route to kiro/codex, NEVER vault-a or vault-b.
    const routed = routeDelegation(preferences, usage, {
      tier: 'light',
      now: NOW,
      antigravityHeadless: { pinnedAccount: 'system' }
    })
    expect(routed.status).toBe('routed')
    if (routed.status === 'routed') {
      expect(routed.route.agent).not.toBe('antigravity')
      expect(routed.alternatives.some((alt) => alt.agent === 'antigravity')).toBe(false)
    }

    // Explicit --agent antigravity when pinned account is exhausted must return exhausted (no rotation).
    const forced = routeDelegation(preferences, usage, {
      agent: 'antigravity',
      now: NOW,
      antigravityHeadless: { pinnedAccount: 'system' }
    })
    expect(forced.status).toBe('exhausted')

    // Even when pinned vault-a has quota, alternatives must NEVER include vault-b.
    const pinnedHealthy = routeDelegation(preferences, usage, {
      tier: 'light',
      now: NOW,
      antigravityHeadless: { pinnedAccount: 'vault-a' }
    })
    expect(pinnedHealthy.status).toBe('routed')
    if (pinnedHealthy.status === 'routed') {
      expect(pinnedHealthy.route.agent).toBe('antigravity')
      expect(pinnedHealthy.route.accountId).toBe('vault-a')
      expect(pinnedHealthy.alternatives.some((alt) => alt.agent === 'antigravity')).toBe(false)
    }
  })

  it('announces headless-only mode and pinned account in the usage brief', () => {
    const usage: DelegationAccountUsage[] = [
      account('claude', 'me', 'me@example.com', [weekly(10)], true),
      account('antigravity', null, 'system', [weekly(20)], true),
      account('codex', null, 'System default', [weekly(30)], true)
    ]

    const headlessBrief = buildDelegationAdvice(
      preferences,
      usage,
      { agent: 'claude', accountId: 'me' },
      NOW,
      { delegationMode: 'headless', headlessAccount: 'system', headlessMaxParallel: 2 }
    )
    expect(headlessBrief.advice).toContain(
      'antigravity: headless agy -p (pinned: system), no account switching'
    )

    const orcaBrief = buildDelegationAdvice(
      preferences,
      usage,
      { agent: 'claude', accountId: 'me' },
      NOW,
      { delegationMode: 'orca', headlessAccount: 'system', headlessMaxParallel: 2 }
    )
    expect(orcaBrief.advice).toContain(
      'antigravity: visible terminal worker (pinned: system), no account switching'
    )
  })
})
