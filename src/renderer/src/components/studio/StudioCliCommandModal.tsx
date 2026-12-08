import React, { useCallback, useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  Settings,
  Terminal,
  X
} from 'lucide-react'
import { normalizeUsagePercentageDisplay } from '../../../../shared/agent-usage/display/usage-percentage-display'
import type { StudioCliSlashCommandResult } from '../../../../shared/studio/studio-cli-slash-catalog'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { ProviderIdentityCard } from '@/components/status-bar/accounts/ProviderIdentityCard'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { hasPopulatedQuotaWindows, useStudioQuotaRows } from './studio-quota-bars'
import {
  closeStudioCliModal,
  useStudioUiSelector,
  type StudioCliModalRequest
} from './studio-ui-store'

// Fork: renders live visual progress-bar quota cards across all CLIs/accounts and non-interactive CLI slash output.

async function runAgyUsageCliCommand(): Promise<StudioCliSlashCommandResult | null> {
  if (!window.api.companionHub?.runCliSlashCommand) {
    return null
  }
  return window.api.companionHub
    .runCliSlashCommand({ agent: 'antigravity', command: 'usage' })
    .catch(() => null)
}

async function runModalCliSlashCommand(
  request: Extract<StudioCliModalRequest, { kind: 'cli-output' }>
): Promise<StudioCliSlashCommandResult> {
  if (!window.api.companionHub?.runCliSlashCommand) {
    return {
      ok: false,
      invocation: request.command,
      stdout: '',
      stderr: 'Official CLI slash runner bridge unavailable.',
      durationMs: 0
    }
  }
  return window.api.companionHub
    .runCliSlashCommand({
      agent: request.agent,
      command: request.command,
      args: request.args,
      cwd: request.cwd
    })
    .catch((err: unknown) => ({
      ok: false,
      invocation: request.command,
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
      durationMs: 0
    }))
}

function UsageModalBody(props: {
  request: Extract<StudioCliModalRequest, { kind: 'usage' }>
}): React.JSX.Element {
  const t = useTranslate()
  const display = normalizeUsagePercentageDisplay(useAppStore((s) => s.usagePercentageDisplay))
  const [cliResult, setCliResult] = useState<StudioCliSlashCommandResult | null>(null)
  const [cliLoading, setCliLoading] = useState(props.request.agent === 'antigravity')
  const [showAllProviders, setShowAllProviders] = useState(false)
  const [showRawCli, setShowRawCli] = useState(false)

  const runAgyProbe = useCallback(async () => {
    if (props.request.agent !== 'antigravity') {
      setCliLoading(false)
      return
    }
    setCliLoading(true)
    const nextCli = await runAgyUsageCliCommand()
    if (nextCli) {
      setCliResult(nextCli)
    }
    setCliLoading(false)
  }, [props.request.agent])

  useEffect(() => {
    void runAgyProbe()
  }, [runAgyProbe])

  const quota = useStudioQuotaRows({
    agent: props.request.agent,
    systemDefaultLabel: t('studio.slashModal.activeCliLogin', 'Active CLI account'),
    savedAccountLabel: t('studio.slashModal.savedAccount', 'Saved account'),
    agyCliStdout: cliResult?.stdout,
    autoRefreshOnMount: true
  })

  const busy = quota.refreshing || cliLoading
  const populatedPrimary = quota.primaryRows.filter((r) => hasPopulatedQuotaWindows(r.limits))
  const visibleRows =
    populatedPrimary.length > 0
      ? populatedPrimary
      : quota.primaryRows.length > 0
        ? quota.primaryRows
        : quota.otherRows
  const extraRows =
    populatedPrimary.length > 0 || quota.primaryRows.length > 0 ? quota.otherRows : []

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
            disabled={busy}
            onClick={() => {
              void quota.refreshNow()
              void runAgyProbe()
            }}
          >
            <RefreshCw className={busy ? 'size-3 animate-spin' : 'size-3'} />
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

      {visibleRows.length > 0 ? (
        <div className="flex flex-col gap-3" data-studio-quota-bars="true">
          {visibleRows.map((row) =>
            row.limits ? (
              <ProviderIdentityCard
                key={`${row.provider}:${row.key}`}
                p={row.limits}
                accountLabel={row.label}
                usagePercentageDisplay={display}
              />
            ) : null
          )}
        </div>
      ) : busy ? (
        <div className="flex items-center gap-2 rounded-lg border border-studio-card-border bg-studio-card px-3 py-4 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          <span>{t('studio.slashModal.loadingUsage', 'Reading live CLI quota usage…')}</span>
        </div>
      ) : (
        <div className="rounded-lg border border-studio-card-border bg-studio-card px-3 py-3 text-xs text-muted-foreground">
          {t(
            'studio.slashModal.noDirectQuota',
            'No direct quota meter is registered for this CLI yet. Click Refresh or open Accounts in Settings to configure credentials.'
          )}
        </div>
      )}

      {extraRows.length > 0 ? (
        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setShowAllProviders((prev) => !prev)}
            className="flex items-center gap-1 self-start text-2xs font-medium text-muted-foreground hover:text-foreground"
          >
            {showAllProviders ? (
              <ChevronDown className="size-3" />
            ) : (
              <ChevronRight className="size-3" />
            )}
            <span>
              {showAllProviders
                ? t('studio.slashModal.hideOtherClis', 'Hide other CLI quotas')
                : t('studio.slashModal.showOtherClis', 'Show all configured CLI quotas')}
            </span>
          </button>
          {showAllProviders
            ? extraRows.map((row) =>
                row.limits ? (
                  <ProviderIdentityCard
                    key={`${row.provider}:${row.key}`}
                    p={row.limits}
                    accountLabel={row.label}
                    usagePercentageDisplay={display}
                  />
                ) : null
              )
            : null}
        </div>
      ) : null}

      {cliResult && (cliResult.stdout || cliResult.stderr) ? (
        <div className="flex flex-col gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => setShowRawCli((prev) => !prev)}
            className="flex items-center gap-1 self-start text-2xs text-muted-foreground hover:text-foreground"
          >
            {showRawCli ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            <span className="font-mono">{`$ ${cliResult.invocation}`}</span>
          </button>
          {showRawCli ? (
            <pre className="scrollbar-sleek max-h-40 overflow-auto rounded-lg border border-studio-card-border bg-studio-card p-3 whitespace-pre-wrap break-words font-mono text-2xs leading-relaxed text-foreground">
              {cliResult.stdout || cliResult.stderr}
            </pre>
          ) : null}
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
    const res = await runModalCliSlashCommand(props.request)
    setResult(res)
    setRunning(false)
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
