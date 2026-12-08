import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { clampUsedPercent } from '../../../../shared/agent-usage/display/usage-percentage-display'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getUsageHeadlineSection } from '@/components/status-bar/usage/usage-headline-sections'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  getStudioAccountCacheSnapshot,
  isStudioAccountPickerAgent,
  refreshStudioExternalAccounts,
  subscribeStudioAccountCache,
  type StudioAccountOption
} from './studio-cli-account-switch'

// Fork: projects selectable accounts & live quota % for Claude, ChatGPT/Codex, Kiro, Mistral Vibe, and OpenCode.

function primaryUsedPercent(limits: ProviderRateLimits | null | undefined): number | null {
  if (!limits || limits.status !== 'ok') {
    return null
  }
  const headline = getUsageHeadlineSection(limits, undefined, 'primary')
  return headline ? clampUsedPercent(headline.window.usedPercent) : null
}

function isProviderConfigured(limits: ProviderRateLimits | null | undefined): boolean {
  return Boolean(limits && limits.status !== 'unavailable' && limits.status !== 'idle')
}

export function useStudioCliAccounts(rawAgent: string | undefined): {
  agent: TuiAgent | null
  accounts: StudioAccountOption[]
  activeAccount: StudioAccountOption | null
  switching: boolean
} {
  const t = useTranslate()
  const settings = useAppStore((s) => s.settings)
  const rateLimits = useAppStore((s) => s.rateLimits)
  const cache = useSyncExternalStore(subscribeStudioAccountCache, getStudioAccountCacheSnapshot)
  const agent = isStudioAccountPickerAgent(rawAgent) ? rawAgent : null

  useEffect(() => {
    if (agent) {
      refreshStudioExternalAccounts(agent)
    }
  }, [agent])

  const systemDefaultLabel = t('auto.components.status.bar.StatusBar.c676918adc', 'System default')
  const activeCliBadgeLabel = t('studio.slashModal.activeInCliBadge', 'Active in CLI')
  const currentCliLoginLabel = t('studio.accountPicker.currentCliLogin', 'Current CLI login')
  const savedKiroLabel = t('accounts.kiro.saved', 'Saved Kiro account')

  const accounts = useMemo((): StudioAccountOption[] => {
    if (!agent) {
      return []
    }

    if (agent === 'claude') {
      const managed = (settings?.claudeManagedAccounts ?? []).filter(
        (account) => account.managedAuthRuntime !== 'wsl'
      )
      const activeId =
        settings?.activeClaudeManagedAccountIdsByRuntime?.host ??
        settings?.activeClaudeManagedAccountId ??
        null
      if (managed.length === 0 && !isProviderConfigured(rateLimits.claude)) {
        return []
      }
      return [
        {
          key: 'system-default',
          id: null,
          label: systemDefaultLabel,
          sublabel: null,
          selected: activeId === null,
          usedPercent: activeId === null ? primaryUsedPercent(rateLimits.claude) : null
        },
        ...managed.map((account) => {
          const isSelected = account.id === activeId
          const inactive = rateLimits.inactiveClaudeAccounts.find(
            (entry) => entry.accountId === account.id
          )?.rateLimits
          return {
            key: account.id,
            id: account.id,
            label: account.email,
            sublabel: account.organizationName ?? null,
            selected: isSelected,
            usedPercent: primaryUsedPercent(isSelected ? rateLimits.claude : inactive)
          }
        })
      ]
    }

    if (agent === 'codex') {
      const managed = (settings?.codexManagedAccounts ?? []).filter(
        (account) => account.managedHomeRuntime !== 'wsl'
      )
      const activeId =
        settings?.activeCodexManagedAccountIdsByRuntime?.host ??
        settings?.activeCodexManagedAccountId ??
        null
      if (managed.length === 0 && !isProviderConfigured(rateLimits.codex)) {
        return []
      }
      return [
        {
          key: 'system-default',
          id: null,
          label: systemDefaultLabel,
          sublabel: null,
          selected: activeId === null,
          usedPercent: activeId === null ? primaryUsedPercent(rateLimits.codex) : null
        },
        ...managed.map((account) => {
          const isSelected = account.id === activeId
          const inactive = rateLimits.inactiveCodexAccounts.find(
            (entry) => entry.accountId === account.id
          )?.rateLimits
          return {
            key: account.id,
            id: account.id,
            label: account.email,
            sublabel: account.workspaceLabel ?? null,
            selected: isSelected,
            usedPercent: primaryUsedPercent(isSelected ? rateLimits.codex : inactive)
          }
        })
      ]
    }

    if (agent === 'kiro') {
      const state = cache.kiro
      if (state) {
        const rows: StudioAccountOption[] = []
        if (state.currentAccount && !state.activeAccountId) {
          rows.push({
            key: 'cli-current',
            id: null,
            label:
              state.currentAccount.email ??
              rateLimits.kiro?.usageMetadata?.account?.email ??
              currentCliLoginLabel,
            sublabel: activeCliBadgeLabel,
            selected: true,
            usedPercent: primaryUsedPercent(rateLimits.kiro),
            readOnlyCurrent: true
          })
        }
        for (const account of state.accounts) {
          const isSelected = account.id === state.activeAccountId
          const savedLimits =
            rateLimits.kiroAccounts?.find((entry) => entry.accountId === account.id)?.rateLimits ??
            (isSelected ? rateLimits.kiro : null)
          rows.push({
            key: account.id,
            id: account.id,
            label: account.email ?? savedKiroLabel,
            sublabel: isSelected ? activeCliBadgeLabel : null,
            selected: isSelected,
            usedPercent: primaryUsedPercent(savedLimits)
          })
        }
        return rows
      }
      const fallbackSaved = rateLimits.kiroAccounts ?? []
      const rows: StudioAccountOption[] = []
      if (!fallbackSaved.some((entry) => entry.active) && rateLimits.kiro?.status === 'ok') {
        rows.push({
          key: 'cli-current',
          id: null,
          label: rateLimits.kiro.usageMetadata?.account?.email ?? currentCliLoginLabel,
          sublabel: activeCliBadgeLabel,
          selected: true,
          usedPercent: primaryUsedPercent(rateLimits.kiro),
          readOnlyCurrent: true
        })
      }
      for (const entry of fallbackSaved) {
        rows.push({
          key: entry.accountId,
          id: entry.accountId,
          label: entry.email ?? savedKiroLabel,
          sublabel: entry.active ? activeCliBadgeLabel : null,
          selected: entry.active,
          usedPercent: primaryUsedPercent(entry.rateLimits)
        })
      }
      return rows
    }

    if (agent === 'mistral-vibe') {
      const state = cache.mistral
      if (!state) {
        return []
      }
      const activeId = state.currentAccount
        ? (state.accounts.find(
            (account) => account.keyFingerprint === state.currentAccount?.keyFingerprint
          )?.id ?? null)
        : null
      const rows: StudioAccountOption[] = []
      if (state.currentAccount && !activeId) {
        rows.push({
          key: 'cli-current',
          id: null,
          label: state.currentAccount.customer,
          sublabel: state.currentAccount.planName ?? activeCliBadgeLabel,
          selected: true,
          usedPercent: null,
          readOnlyCurrent: true
        })
      }
      for (const account of state.accounts) {
        const isSelected = account.id === activeId
        const savedLimits = rateLimits.mistralAccounts?.find(
          (entry) => entry.accountId === account.id
        )?.rateLimits
        rows.push({
          key: account.id,
          id: account.id,
          label: account.customer,
          sublabel: account.planName,
          selected: isSelected,
          usedPercent: primaryUsedPercent(savedLimits)
        })
      }
      return rows
    }

    if (agent === 'opencode' || agent === 'opencode2') {
      const state = cache.opencode
      if (!state || state.accounts.length === 0) {
        return []
      }
      return [
        {
          key: 'system-default',
          id: null,
          label: systemDefaultLabel,
          sublabel: null,
          selected: state.activeAccountId === null,
          usedPercent:
            state.activeAccountId === null ? primaryUsedPercent(rateLimits.opencodeGo) : null
        },
        ...state.accounts.map((account) => {
          const isSelected = account.id === state.activeAccountId
          const savedLimits = rateLimits.openCodeAccounts?.find(
            (entry) => entry.accountId === account.id
          )?.rateLimits
          return {
            key: account.id,
            id: account.id,
            label: account.label,
            sublabel: null,
            selected: isSelected,
            usedPercent: primaryUsedPercent(savedLimits)
          }
        })
      ]
    }

    return []
  }, [
    activeCliBadgeLabel,
    agent,
    cache.kiro,
    cache.mistral,
    cache.opencode,
    currentCliLoginLabel,
    rateLimits,
    savedKiroLabel,
    settings,
    systemDefaultLabel
  ])

  const activeAccount = useMemo(
    () => accounts.find((option) => option.selected) ?? accounts[0] ?? null,
    [accounts]
  )

  return {
    agent,
    accounts,
    activeAccount,
    switching: agent !== null && cache.switchingAgent === agent
  }
}

export function useHasStudioAccountPicker(rawAgent: string | undefined): boolean {
  return useStudioCliAccounts(rawAgent).accounts.length > 0
}
