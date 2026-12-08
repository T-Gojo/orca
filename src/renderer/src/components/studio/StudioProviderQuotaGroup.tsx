import React, { useState } from 'react'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import {
  clampUsedPercent,
  type UsagePercentageDisplay
} from '../../../../shared/agent-usage/display/usage-percentage-display'
import { getProviderDisplayName } from '../../../../shared/agent-usage/display/usage-provider-windows'
import { getProviderUsageStatusLabel } from '../../../../shared/agent-usage/status-copy/usage-error-copy'
import type { AccountLimitRow } from '@/components/stats/usage-account-limits-model'
import { ProviderIdentityCard } from '@/components/status-bar/accounts/ProviderIdentityCard'
import {
  formatTimeAgo,
  ProviderIcon,
  ProviderPanel
} from '@/components/status-bar/usage/provider-usage-panel'
import { getUsageHeadlineSection } from '@/components/status-bar/usage/usage-headline-sections'
import {
  UsageBar,
  UsageValue,
  useUsageDisplayLabel
} from '@/components/status-bar/usage/usage-meter'
import { useTranslate } from '@/i18n/use-translate'

// Fork: renders a provider's active CLI login card at the top and all other saved accounts in compact minimized rows below.

export function groupRowsByProvider(rows: readonly AccountLimitRow[]): AccountLimitRow[][] {
  const groups: AccountLimitRow[][] = []
  const byProvider = new Map<AccountLimitRow['provider'], AccountLimitRow[]>()
  for (const row of rows) {
    const existing = byProvider.get(row.provider)
    if (existing) {
      existing.push(row)
    } else {
      const created = [row]
      byProvider.set(row.provider, created)
      groups.push(created)
    }
  }
  return groups
}

function ActiveCliBadge(): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      data-active-cli-account="true"
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-secondary px-2 py-0.5 text-3xs font-medium text-foreground"
    >
      <span className="size-1.5 rounded-full bg-studio-send-accent" />
      <span>{t('studio.slashModal.activeInCliBadge', 'Active in CLI')}</span>
    </span>
  )
}

function MinimizedSavedAccountRow(props: {
  row: AccountLimitRow
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const limits = props.row.limits
  const headline = limits ? getUsageHeadlineSection(limits, t, 'primary') : null
  const used = headline ? clampUsedPercent(headline.window.usedPercent) : null

  return (
    <div data-minimized-saved-account={props.row.key}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="group flex w-full items-center justify-between gap-2.5 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent/50"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
          )}
          <span
            className="min-w-0 truncate text-muted-foreground transition-colors group-hover:text-foreground"
            title={props.row.label}
          >
            {props.row.label}
          </span>
        </span>
        {used !== null && headline ? (
          <span className="flex shrink-0 items-center gap-2">
            <span className="text-3xs text-muted-foreground/80">{headline.label}</span>
            <UsageBar
              usedPercent={used}
              display={props.display}
              tone="health"
              className="h-1.5 w-16 shrink-0"
              trackClassName="bg-foreground/10"
            />
            <UsageValue
              usedPercent={used}
              display={props.display}
              className="w-9 shrink-0 text-right font-medium text-foreground/85"
            />
          </span>
        ) : (
          <span className="shrink-0 text-2xs text-muted-foreground">
            {limits
              ? getProviderUsageStatusLabel(limits, t)
              : t(
                  'auto.components.status.bar.antigravityAccounts.neverRead',
                  'No reading yet. Refresh to read it.'
                )}
          </span>
        )}
      </button>
      {expanded && limits ? (
        <div className="space-y-2 border-t border-border/40 bg-studio-card px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <span className="truncate font-medium text-foreground">{props.row.label}</span>
            <span className="shrink-0">
              {limits.updatedAt
                ? t('auto.components.status.bar.tooltip.updatedAgo', 'Updated {{time}}', {
                    time: formatTimeAgo(limits.updatedAt, t)
                  })
                : t('auto.components.status.bar.tooltip.notYetUpdated', 'Not yet updated')}
            </span>
          </div>
          <ProviderPanel
            p={limits}
            embedded
            showResetCredits={false}
            usagePercentageDisplay={props.display}
          />
        </div>
      ) : null}
    </div>
  )
}

function MinimizedSavedAccountsSection(props: {
  rows: readonly AccountLimitRow[]
  display: UsagePercentageDisplay
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(true)
  const displayLabel = useUsageDisplayLabel(props.display)
  if (props.rows.length === 0) {
    return null
  }

  return (
    <div className="flex flex-col gap-1.5" data-minimized-saved-accounts="true">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="flex items-center gap-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          <span>
            {t('studio.slashModal.savedAccountsCount', 'Saved accounts ({{count}})', {
              count: props.rows.length
            })}
          </span>
        </button>
        {open ? <span className="text-3xs text-muted-foreground">{displayLabel}</span> : null}
      </div>
      {open ? (
        <div className="divide-y divide-border/50 overflow-hidden rounded-lg border border-studio-card-border bg-studio-card/60">
          {props.rows.map((row) => (
            <MinimizedSavedAccountRow
              key={`${row.provider}:${row.key}`}
              row={row}
              display={props.display}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function StudioProviderQuotaGroup(props: {
  rows: readonly AccountLimitRow[]
  display: UsagePercentageDisplay
  busy: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  if (props.rows.length === 0) {
    return null
  }
  const provider = props.rows[0].provider
  const providerName = getProviderDisplayName(provider)
  const activeRow = props.rows.find((row) => row.active) ?? null
  const savedRows = props.rows.filter((row) => !row.active)

  return (
    <div className="flex flex-col gap-2.5" data-provider-quota-group={provider}>
      {activeRow ? (
        activeRow.limits ? (
          <ProviderIdentityCard
            p={activeRow.limits}
            accountLabel={activeRow.label}
            accountBadge={<ActiveCliBadge />}
            usagePercentageDisplay={props.display}
          />
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <ProviderIcon provider={provider} />
              <span className="truncate font-medium text-foreground">{activeRow.label}</span>
              <ActiveCliBadge />
            </div>
            {props.busy ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : null}
          </div>
        )
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-2.5 text-xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <ProviderIcon provider={provider} />
            <span className="truncate">
              {t('studio.slashModal.noActiveCliAccount', 'No active login in {{provider}} CLI', {
                provider: providerName
              })}
            </span>
          </span>
        </div>
      )}
      <MinimizedSavedAccountsSection rows={savedRows} display={props.display} />
    </div>
  )
}
