import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitState,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { mapAgentToRateLimitProvider } from '../../../../shared/studio/studio-cli-slash-catalog'
import {
  buildAccountLimitRows,
  type AccountLimitRow
} from '@/components/stats/usage-account-limits-model'
import { useAppStore } from '@/store/index'

// Fork: parses official CLI quota tables into visual progress-bar ProviderRateLimits and merges multi-account rate limits.

const EPOCH_ZERO_CUTOFF_MS = 86_400_000

function parseResetTimestampMs(raw: string): number | null {
  const cleaned = raw.trim()
  if (!cleaned) {
    return null
  }
  const isoCandidate = cleaned.replace(/\s+IST$/i, '+05:30').replace(/\s+UTC$/i, 'Z')
  const parsed = Date.parse(isoCandidate)
  if (!Number.isFinite(parsed) || parsed <= EPOCH_ZERO_CUTOFF_MS) {
    return null
  }
  return parsed
}

export function parseAgyCliUsageToRateLimits(stdout: string): ProviderRateLimits | null {
  const buckets: RateLimitBucket[] = []
  const lines = stdout.split(/\r?\n/)

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || /^quota:?$/i.test(line)) {
      continue
    }
    const match =
      /^(.+?)\s+((?:Five\s+Hour|5[- ]?Hour|Weekly|Daily|Monthly)\s+Limit)\s+Remaining\s+(\d{1,3})%(?:\s+(.+))?$/i.exec(
        line
      )
    if (!match) {
      continue
    }
    const group = match[1]?.trim() || 'Models'
    const rawWindow = match[2]?.trim() || 'Limit'
    const remaining = Number.parseInt(match[3] ?? '100', 10)
    if (!Number.isFinite(remaining)) {
      continue
    }
    const usedPercent = Math.max(0, Math.min(100, 100 - remaining))
    const isFiveHour = /five\s+hour|5[- ]?hour/i.test(rawWindow)
    const isWeekly = /weekly/i.test(rawWindow)
    const windowName = isFiveHour ? '5h' : isWeekly ? 'Weekly' : rawWindow.replace(/\s+Limit$/i, '')
    const windowMinutes = isFiveHour ? 300 : isWeekly ? 10_080 : 0
    const resetsAt = match[4] ? parseResetTimestampMs(match[4]) : null

    buckets.push({
      name: `${group} · ${windowName}`,
      group,
      windowName,
      usedPercent,
      windowMinutes,
      resetsAt,
      resetDescription: null
    })
  }

  if (buckets.length === 0) {
    return null
  }

  const pickMostConstrained = (minutes: number): RateLimitWindow | null => {
    const matching = buckets.filter((b) => b.windowMinutes === minutes)
    if (matching.length === 0) {
      return null
    }
    const top = matching.reduce((best, cur) => (cur.usedPercent > best.usedPercent ? cur : best))
    return {
      usedPercent: top.usedPercent,
      windowMinutes: top.windowMinutes,
      resetsAt: top.resetsAt,
      resetDescription: top.resetDescription
    }
  }

  return {
    provider: 'antigravity',
    session: pickMostConstrained(300),
    weekly: pickMostConstrained(10_080),
    buckets,
    updatedAt: Date.now(),
    status: 'ok',
    error: null
  }
}

export function hasPopulatedQuotaWindows(limits: ProviderRateLimits | null | undefined): boolean {
  if (!limits) {
    return false
  }
  return Boolean(
    (limits.buckets && limits.buckets.length > 0) ||
    limits.session ||
    limits.weekly ||
    limits.monthly ||
    limits.extraUsage
  )
}

let cachedRateState: RateLimitState | null = null
let initialRefreshTriggered = false

async function executeQuotaRefreshNow(
  setRefreshing: (next: boolean) => void,
  setRateState: (next: RateLimitState) => void
): Promise<void> {
  if (!window.api?.rateLimits) {
    return
  }
  setRefreshing(true)
  try {
    const next = await window.api.rateLimits.refresh().catch(() => null)
    if (next) {
      cachedRateState = next
      setRateState(next)
    }
  } finally {
    setRefreshing(false)
  }
}

export function useStudioQuotaRows(args: {
  agent: string
  systemDefaultLabel: string
  savedAccountLabel: string
  agyCliStdout?: string
  autoRefreshOnMount?: boolean
}): {
  primaryRows: AccountLimitRow[]
  otherRows: AccountLimitRow[]
  refreshing: boolean
  refreshNow: () => Promise<void>
} {
  const settings = useAppStore((s) => s.settings)
  const [rateState, setRateState] = useState<RateLimitState | null>(cachedRateState)
  const [refreshing, setRefreshing] = useState(false)

  const refreshNow = useCallback(async () => {
    await executeQuotaRefreshNow(setRefreshing, setRateState)
  }, [])

  useEffect(() => {
    if (!window.api?.rateLimits) {
      return
    }
    let cancelled = false
    void window.api.rateLimits
      .get()
      .then((initial) => {
        if (cancelled) {
          return
        }
        cachedRateState = initial
        setRateState(initial)
        const shouldRefresh =
          args.autoRefreshOnMount === true ||
          (!initialRefreshTriggered &&
            !initial.claude &&
            !initial.codex &&
            !initial.antigravity &&
            !initial.kiro &&
            !(initial.mistralAccounts && initial.mistralAccounts.length > 0))
        if (shouldRefresh) {
          initialRefreshTriggered = true
          void refreshNow()
        }
      })
      .catch(() => {})

    return window.api.rateLimits.onUpdate((updated) => {
      cachedRateState = updated
      setRateState(updated)
    })
  }, [args.autoRefreshOnMount, refreshNow])

  const parsedAgy = useMemo(
    () => (args.agyCliStdout ? parseAgyCliUsageToRateLimits(args.agyCliStdout) : null),
    [args.agyCliStdout]
  )

  const allRows = useMemo((): AccountLimitRow[] => {
    const base = rateState
      ? buildAccountLimitRows(settings, rateState, {
          systemDefault: args.systemDefaultLabel,
          savedAccount: args.savedAccountLabel
        })
      : []

    if (!parsedAgy) {
      return base
    }
    const hasPopulatedAgy = base.some(
      (row) => row.provider === 'antigravity' && hasPopulatedQuotaWindows(row.limits)
    )
    if (hasPopulatedAgy) {
      return base
    }
    const withoutEmptyAgy = base.filter((row) => row.provider !== 'antigravity')
    return [
      {
        provider: 'antigravity',
        key: 'agy-cli-active',
        label: args.systemDefaultLabel,
        active: true,
        limits: parsedAgy
      },
      ...withoutEmptyAgy
    ]
  }, [args.savedAccountLabel, args.systemDefaultLabel, parsedAgy, rateState, settings])

  const mappedProvider = mapAgentToRateLimitProvider(args.agent)
  const primaryRows = useMemo(
    () => (mappedProvider ? allRows.filter((row) => row.provider === mappedProvider) : []),
    [allRows, mappedProvider]
  )
  const otherRows = useMemo(
    () => (mappedProvider ? allRows.filter((row) => row.provider !== mappedProvider) : allRows),
    [allRows, mappedProvider]
  )

  return { primaryRows, otherRows, refreshing, refreshNow }
}
