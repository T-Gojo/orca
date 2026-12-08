import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Copy, Loader2, RefreshCw, Settings, Terminal, X } from 'lucide-react'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { normalizeUsagePercentageDisplay } from '../../../../shared/agent-usage/display/usage-percentage-display'
import {
  mapAgentToRateLimitProvider,
  type StudioCliSlashCommandResult
} from '../../../../shared/studio/studio-cli-slash-catalog'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { ProviderIdentityCard } from '@/components/status-bar/accounts/ProviderIdentityCard'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  closeStudioCliModal,
  useStudioUiSelector,
  type StudioCliModalRequest
} from './studio-ui-store'

// Fork: renders live official-CLI `/usage` quota cards and non-interactive CLI slash command output (`/help`, `/credits`, `/agents`, etc.).

function extractProvidersFromState(state: RateLimitState | null): ProviderRateLimits[] {
  if (!state) {
    return []
  }
  const candidates: (ProviderRateLimits | null | undefined)[] = [
    state.antigravity,
    state.claude,
    state.codex,
    state.kiro,
    state.cursor,
    state.grok,
    state.kimi,
    state.opencodeGo,
    state.zcode,
    state.minimax
  ]
  return candidates.filter((item): item is ProviderRateLimits => Boolean(item))
}

function UsageModalBody(props: {
  request: Extract<StudioCliModalRequest, { kind: 'usage' }>
}): React.JSX.Element {
  const t = useTranslate()
  const display = normalizeUsagePercentageDisplay(useAppStore((s) => s.usagePercentageDisplay))
  const [rateState, setRateState] = useState<RateLimitState | null>(null)
  const [cliResult, setCliResult] = useState<StudioCliSlashCommandResult | null>(null)
  const [refreshing, setRefreshing] = useState(true)
  const [showAllProviders, setShowAllProviders] = useState(false)

  const mappedProvider = mapAgentToRateLimitProvider(props.request.agent)

  const runFetch = useCallback(
    async (forceRefresh: boolean) => {
      setRefreshing(true)
      try {
        const ratePromise = forceRefresh
          ? window.api.rateLimits.refresh().catch(() => null)
          : window.api.rateLimits.get().catch(() => null)
        const cliPromise =
          props.request.agent === 'antigravity' && window.api.companionHub?.runCliSlashCommand
            ? window.api.companionHub
                .runCliSlashCommand({ agent: 'antigravity', command: 'usage' })
                .catch(() => null)
            : Promise.resolve(null)

        const [nextRate, nextCli] = await Promise.all([ratePromise, cliPromise])
        if (nextRate) {
          setRateState(nextRate)
        }
        if (nextCli) {
          setCliResult(nextCli)
        }
      } finally {
        setRefreshing(false)
      }
    },
    [props.request.agent]
  )

  useEffect(() => {
    void runFetch(false)
    return window.api.rateLimits.onUpdate((updated) => {
      setRateState(updated)
    })
  }, [runFetch])

  const allProviders = useMemo(() => extractProvidersFromState(rateState), [rateState])
  const primaryProvider = useMemo(
    () =>
      mappedProvider
        ? (allProviders.find((entry) => entry.provider === mappedProvider) ?? null)
        : null,
    [allProviders, mappedProvider]
  )
  const otherProviders = useMemo(
    () => allProviders.filter((entry) => entry.provider !== primaryProvider?.provider),
    [allProviders, primaryProvider]
  )

  return (
    <div className="flex flex-col gap-3 p-3.5 text-xs text-foreground">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {t('studio.slashModal.usageSubtitle', 'Live official CLI & account quota readings')}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={refreshing}
            onClick={() => void runFetch(true)}
          >
            <RefreshCw className={refreshing ? 'size-3 animate-spin' : 'size-3'} />
            <span>{t('studio.slashModal.refresh', 'Refresh')}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              closeStudioCliModal()
              useAppStore.getState().setActiveView('settings')
            }}
          >
            <Settings className="size-3" />
            <span>{t('studio.slashModal.accounts', 'Accounts')}</span>
          </Button>
        </div>
      </div>

      {primaryProvider ? (
        <ProviderIdentityCard p={primaryProvider} usagePercentageDisplay={display} />
      ) : refreshing ? (
        <div className="flex items-center gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-4 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{t('studio.slashModal.loadingUsage', 'Reading live CLI quota usage…')}</span>
        </div>
      ) : null}

      {cliResult && (cliResult.stdout || cliResult.stderr) ? (
        <div className="rounded-lg border border-studio-card-border bg-studio-card p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <span className="flex items-center gap-1.5 font-mono">
              <Terminal className="size-3" />
              <span>{`$ ${cliResult.invocation}`}</span>
            </span>
            <span>
              {t('studio.slashModal.durationMs', '{{ms}} ms', { ms: cliResult.durationMs })}
            </span>
          </div>
          <pre className="scrollbar-sleek max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-2xs leading-relaxed text-foreground">
            {cliResult.stdout || cliResult.stderr}
          </pre>
        </div>
      ) : null}

      {!primaryProvider && !cliResult && !refreshing ? (
        <div className="rounded-lg border border-studio-card-border bg-studio-card px-3 py-3 text-xs text-muted-foreground">
          {t(
            'studio.slashModal.noDirectQuota',
            'No direct quota meter is registered for this CLI yet. Click Refresh or open Accounts in Settings to configure credentials.'
          )}
        </div>
      ) : null}

      {otherProviders.length > 0 ? (
        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowAllProviders((prev) => !prev)}
            className="self-start text-2xs font-medium text-muted-foreground hover:text-foreground"
          >
            {showAllProviders
              ? t('studio.slashModal.hideOtherClis', 'Hide other CLI quotas')
              : t('studio.slashModal.showOtherClis', 'Show all configured CLI quotas')}
          </button>
          {showAllProviders
            ? otherProviders.map((prov) => (
                <ProviderIdentityCard
                  key={prov.provider}
                  p={prov}
                  usagePercentageDisplay={display}
                />
              ))
            : null}
        </div>
      ) : null}
    </div>
  )
}

function CliOutputModalBody(props: {
  request: Extract<StudioCliModalRequest, { kind: 'cli-output' }>
}): React.JSX.Element {
  const t = useTranslate()
  const [result, setResult] = useState<StudioCliSlashCommandResult | null>(null)
  const [running, setRunning] = useState(true)
  const [copied, setCopied] = useState(false)

  const execute = useCallback(async () => {
    setRunning(true)
    try {
      if (!window.api.companionHub?.runCliSlashCommand) {
        setResult({
          ok: false,
          invocation: props.request.command,
          stdout: '',
          stderr: 'Official CLI slash runner bridge unavailable.',
          durationMs: 0
        })
        return
      }
      const res = await window.api.companionHub.runCliSlashCommand({
        agent: props.request.agent,
        command: props.request.command,
        args: props.request.args,
        cwd: props.request.cwd
      })
      setResult(res)
    } finally {
      setRunning(false)
    }
  }, [props.request])

  useEffect(() => {
    void execute()
  }, [execute])

  const outputText = result ? result.stdout || result.stderr : ''

  return (
    <div className="flex flex-col gap-3 p-3.5 text-xs text-foreground">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 truncate font-mono text-2xs text-muted-foreground">
          <Terminal className="size-3.5 shrink-0" />
          <span className="truncate">
            {result ? `$ ${result.invocation}` : `/${props.request.command}`}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {result ? (
            <span className="text-2xs text-muted-foreground">
              {t('studio.slashModal.durationMs', '{{ms}} ms', { ms: result.durationMs })}
            </span>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!outputText}
            onClick={() => {
              void navigator.clipboard?.writeText(outputText)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            <span>
              {copied
                ? t('studio.slashModal.copied', 'Copied')
                : t('studio.slashModal.copy', 'Copy')}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={running}
            onClick={() => void execute()}
          >
            <RefreshCw className={running ? 'size-3 animate-spin' : 'size-3'} />
            <span>{t('studio.slashModal.rerun', 'Run again')}</span>
          </Button>
        </div>
      </div>

      {running && !result ? (
        <div className="flex items-center gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{t('studio.slashModal.runningCli', 'Running official CLI command…')}</span>
        </div>
      ) : (
        <pre className="scrollbar-sleek max-h-[56vh] overflow-auto rounded-lg border border-studio-card-border bg-studio-card p-3 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground">
          {outputText || t('studio.slashModal.emptyOutput', '(Command completed with no output)')}
        </pre>
      )}
    </div>
  )
}

export function StudioCliCommandModal(): React.JSX.Element | null {
  const t = useTranslate()
  const request = useStudioUiSelector((s) => s.cliModalRequest)
  if (!request) {
    return null
  }
  const agentLabel = getAgentLabel(request.agent)
  const heading =
    request.kind === 'usage'
      ? t('studio.slashModal.usageTitle', '{{agent}} Quota & Usage', { agent: agentLabel })
      : t('studio.slashModal.cliTitle', '{{agent}} · /{{command}}', {
          agent: agentLabel,
          command: request.command
        })

  return (
    <Dialog open onOpenChange={(open) => !open && closeStudioCliModal()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        surface="panel"
        className="flex max-h-[min(680px,calc(100vh-4rem))] flex-col overflow-hidden sm:max-w-[580px]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <AgentIcon agent={request.agent} size={15} />
            <DialogTitle size="compact">{heading}</DialogTitle>
          </div>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t('studio.slashModal.close', 'Close')}
            >
              <X className="size-3.5" />
            </Button>
          </DialogClose>
        </div>
        <div className="scrollbar-sleek min-h-0 overflow-y-auto">
          {request.kind === 'usage' ? (
            <UsageModalBody key={request.nonce} request={request} />
          ) : (
            <CliOutputModalBody key={request.nonce} request={request} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
