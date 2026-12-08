import React, { useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, Search, Settings2, UserRound } from 'lucide-react'
import { normalizeUsagePercentageDisplay } from '../../../../shared/agent-usage/display/usage-percentage-display'
import { UsageValue } from '@/components/status-bar/usage/usage-meter'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  openStudioAccountsSettingsPage,
  refreshStudioExternalAccounts,
  selectStudioCliAccount
} from './studio-cli-account-switch'
import { useStudioCliAccounts } from './use-studio-cli-accounts'

// Fork: unified pre-session & mid-session account picker across Claude, ChatGPT/Codex, Kiro, Mistral Vibe, and OpenCode (excludes Antigravity).

export function StudioAccountPicker(props: {
  agent: string | undefined
  mode: 'new-conversation' | 'active-session'
  compactToolbar?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const display = normalizeUsagePercentageDisplay(useAppStore((s) => s.usagePercentageDisplay))
  const { agent, accounts, activeAccount, switching } = useStudioCliAccounts(props.agent)

  const filteredAccounts = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return accounts
    }
    return accounts.filter(
      (option) =>
        option.label.toLowerCase().includes(q) ||
        (option.sublabel?.toLowerCase().includes(q) ?? false)
    )
  }, [accounts, query])

  if (!agent || accounts.length === 0 || !activeAccount) {
    return null
  }

  const agentLabel = getAgentLabel(agent)
  const pillLabel = activeAccount.label

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (nextOpen) {
          refreshStudioExternalAccounts(agent, true)
        } else {
          setQuery('')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={switching}
          className={props.compactToolbar ? undefined : 'min-w-14 max-w-32 shrink'}
          data-studio-account-picker={agent}
          aria-label={t('studio.accountPicker.ariaLabel', '{{agent}} account: {{account}}', {
            agent: agentLabel,
            account: pillLabel
          })}
          title={t('studio.accountPicker.tooltip', '{{agent}} account: {{account}}', {
            agent: agentLabel,
            account: pillLabel
          })}
        >
          {switching ? (
            <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />
          ) : (
            <UserRound className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          {props.compactToolbar ? (
            <span data-composer-label className="max-w-32 truncate text-foreground/90">
              {pillLabel}
            </span>
          ) : (
            <span className="min-w-0 truncate text-foreground/90">{pillLabel}</span>
          )}
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-72">
        <div className="px-2 pt-0.5 pb-1.5 text-2xs font-medium text-muted-foreground">
          {t('studio.accountPicker.heading', '{{agent}} Account', { agent: agentLabel })}
        </div>

        {accounts.length > 5 ? (
          <div className="mb-2 flex items-center gap-1.5 rounded-md border border-border bg-input/40 px-2 py-1">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('studio.accountPicker.search', 'Filter accounts…')}
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
        ) : null}

        <div className="scrollbar-sleek max-h-60 overflow-y-auto">
          {filteredAccounts.map((option) => (
            <button
              key={option.key}
              type="button"
              disabled={switching}
              onClick={() => {
                setOpen(false)
                void selectStudioCliAccount({
                  agent,
                  option,
                  mode: props.mode
                })
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent disabled:opacity-50"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-foreground" title={option.label}>
                  {option.label}
                </span>
                {option.sublabel ? (
                  <span className="truncate text-3xs text-muted-foreground">{option.sublabel}</span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {option.usedPercent !== null ? (
                  <UsageValue
                    usedPercent={option.usedPercent}
                    display={display}
                    className="text-2xs text-muted-foreground"
                  />
                ) : null}
                {option.selected ? (
                  <Check className="size-3.5 shrink-0 text-foreground" />
                ) : (
                  <span className="size-3.5 shrink-0" />
                )}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-1.5 border-t border-border pt-1.5">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              openStudioAccountsSettingsPage()
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Settings2 className="size-3.5 shrink-0" />
            <span>{t('studio.accountPicker.manageAccounts', 'Manage accounts…')}</span>
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
