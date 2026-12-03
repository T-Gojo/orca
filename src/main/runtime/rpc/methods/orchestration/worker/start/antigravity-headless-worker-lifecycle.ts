import { homedir } from 'node:os'
import type { WorkerStopReceipt } from '../../../../../../../shared/orchestration/workers/orchestration-worker-stop-receipt'
import {
  getAntigravityHeadlessConfig,
  isAntigravityHeadlessMode,
  resolvePinnedAntigravityAccount
} from '../../../../../../antigravity/antigravity-headless-mode'
import { isHeadlessAntigravityHandle } from '../../../../../../antigravity/antigravity-headless-command'
import {
  getActiveHeadlessAntigravityRun,
  stopActiveHeadlessAntigravityRun
} from '../../../../../../antigravity/antigravity-headless-runner'
import { getAntigravityAccountService } from '../../../../../../antigravity/native-account-host'
import { delegationAccountEnv } from '../../../../../../delegation/delegation-account-env'
import { withConfiguredProxyEnv } from '../../../../../../network/configured-proxy-child-env'
import { ANTIGRAVITY_PROBE_ENV } from '../../../../../../rate-limits/providers/antigravity/antigravity-usage-command'
import { hostShellEnvironment } from '../../../../../agent-session/environment/structured-agent-shell-environment'
import type { OrcaRuntimeService } from '../../../../../orca-runtime'
import type { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import type { DispatchContextRow } from '../../../../../orchestration/db/orchestration-records'
import {
  readWorkerResumeSession,
  resolveWorkerLineage
} from '../../../../../orchestration/db/dispatch-context/worker-follow-up-lineage'
import type { WorkerTerminalResourceRow } from '../../../../../orchestration/terminal-authority/release/worker-terminal-ownership'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import { earlierWork, parseStartOptions } from '../follow-up/worker-earlier-work'
import type { WorkerFollowUpPlacement } from '../follow-up/worker-follow-up-choice'
import type { WorkerFollowUp } from '../follow-up/worker-follow-up-placement'

export function resolveHeadlessPermissionArgs(runtime: OrcaRuntimeService): string[] {
  const configured = runtime.getClientSettings().agentDefaultArgs?.antigravity?.trim() ?? ''
  if (!configured) {
    return []
  }
  const tokens = configured.split(/\s+/).filter(Boolean)
  const flags: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === '--dangerously-skip-permissions' || token === '-dangerously-skip-permissions') {
      flags.push('--dangerously-skip-permissions')
    } else if ((token === '--mode' || token === '-mode') && tokens[i + 1]) {
      flags.push('--mode', tokens[i + 1])
      i++
    }
  }
  return flags
}

export async function resolvePinnedHeadlessAccount(
  runtime: OrcaRuntimeService,
  requestedAccount: string | undefined
): Promise<{
  accountKey: string
  accountLabel: string
  env: NodeJS.ProcessEnv
  homeDir: string
}> {
  const config = getAntigravityHeadlessConfig()
  const accounts = await getAntigravityAccountService({ runtime: 'host' })
    .then((service) => service.listAccounts())
    .then((state) => state.accounts)
    .catch(() => [])
  const pinned = resolvePinnedAntigravityAccount(config.headlessAccount, accounts)
  if (pinned.kind === 'missing') {
    throw new OrchestrationError(
      'invalid_argument',
      `Pinned Antigravity headless account "${pinned.configured}" was not found in Orca. Update antigravity.headlessAccount to "system" or a saved account.`
    )
  }
  if (requestedAccount && requestedAccount !== 'auto') {
    const allowed =
      (pinned.kind === 'system' && requestedAccount === 'system') ||
      (pinned.kind === 'vault' &&
        (requestedAccount === pinned.id ||
          pinned.email?.toLowerCase() === requestedAccount.toLowerCase()))
    if (!allowed) {
      const label = pinned.kind === 'system' ? 'system' : (pinned.email ?? pinned.id)
      throw new OrchestrationError(
        'invalid_argument',
        `Antigravity is in headless-only mode (pinned: ${label}), no rotation. Requested account "${requestedAccount}" is blocked.`
      )
    }
  }
  const baseEnv: NodeJS.ProcessEnv = {
    ...(await hostShellEnvironment()),
    ...ANTIGRAVITY_PROBE_ENV,
    ORCA_DELEGATION_WORKER: '1'
  }
  const stored = runtime.requireStore?.().getSettings()
  const proxySettings =
    stored && 'httpProxyUrl' in stored
      ? {
          httpProxyUrl: typeof stored.httpProxyUrl === 'string' ? stored.httpProxyUrl : undefined,
          httpProxyBypassRules:
            'httpProxyBypassRules' in stored && typeof stored.httpProxyBypassRules === 'string'
              ? stored.httpProxyBypassRules
              : undefined
        }
      : undefined
  const proxyEnv: NodeJS.ProcessEnv = withConfiguredProxyEnv(baseEnv, proxySettings) ?? baseEnv
  if (pinned.kind === 'system') {
    return {
      accountKey: 'antigravity:system',
      accountLabel: 'system',
      env: proxyEnv,
      homeDir: proxyEnv.HOME ?? proxyEnv.USERPROFILE ?? homedir()
    }
  }
  const overlayEnv = await delegationAccountEnv('antigravity', pinned.id)
  return {
    accountKey: `antigravity:${pinned.id}`,
    accountLabel: pinned.email ?? pinned.id,
    env: { ...proxyEnv, ...overlayEnv },
    homeDir: overlayEnv.HOME ?? homedir()
  }
}

export function readHeadlessFollowUpConversationId(
  db: OrchestrationDb,
  followUp: WorkerFollowUp | undefined
): string | null {
  if (!followUp) {
    return null
  }
  const lineage = resolveWorkerLineage(db, followUp.of)
  const resource = lineage?.resource ?? db.getWorkerTerminalResourceByOwner(followUp.of)
  const session = readWorkerResumeSession(resource)
  return session?.agent === 'antigravity' && session.providerSession.id
    ? session.providerSession.id
    : null
}

/** Fork: keeps follow-ups to a headless Antigravity worker on `agy -p --conversation <id>` (FORK.md §17). */
export function chooseHeadlessAntigravityFollowUpPlacement(
  db: OrchestrationDb,
  latest: DispatchContextRow,
  worker: { start_options: string },
  found: WorkerTerminalResourceRow | undefined,
  worktreeId: string
): WorkerFollowUpPlacement | null {
  const options = parseStartOptions(worker.start_options)
  const isHeadlessTarget =
    isHeadlessAntigravityHandle(found?.terminal_handle) ||
    (isAntigravityHeadlessMode() && options.agent === 'antigravity')
  if (!isHeadlessTarget || !isAntigravityHeadlessMode()) {
    return null
  }
  const session = readWorkerResumeSession(found)
  const hasConversation = Boolean(session?.agent === 'antigravity' && session.providerSession.id)
  return {
    delivery: hasConversation ? 'reopened' : 'started_fresh',
    worktreeId,
    agent: 'antigravity',
    ...(options.model ? { model: options.model } : {}),
    ...(options.effort ? { effort: options.effort } : {}),
    ...(hasConversation ? {} : { earlierWork: earlierWork(db, latest) })
  }
}

/** Fork: live/exited status for a headless Antigravity worker in `worker-show` (FORK.md §17). */
export function inspectHeadlessAntigravityWorker(
  dispatchId: string,
  terminalHandle: string
): {
  terminal: null
  exact: true
  status: 'live' | 'exited'
  terminalHandle: string
} | null {
  if (!isHeadlessAntigravityHandle(terminalHandle)) {
    return null
  }
  const active = getActiveHeadlessAntigravityRun(dispatchId)
  return {
    terminal: null,
    exact: true,
    status: active ? 'live' : 'exited',
    terminalHandle
  }
}

/** Fork: cancels a running or queued headless Antigravity worker on `worker-stop` (FORK.md §17). */
export function stopHeadlessAntigravityWorker(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  dispatchId: string,
  handle: string
): WorkerStopReceipt | null {
  if (!isHeadlessAntigravityHandle(handle)) {
    return null
  }
  const cancelled = stopActiveHeadlessAntigravityRun(dispatchId)
  if (db.getWorkerDispatch(dispatchId)?.state !== 'stopped') {
    db.settleWorkerStop(dispatchId)
  }
  runtime.notifyMessageArrived(`dispatch:${dispatchId}`, 'status')
  return {
    dispatchId,
    state: db.getWorkerDispatch(dispatchId)?.state ?? 'stopped',
    alreadySettled: false,
    processAction: cancelled ? 'closed_agent_terminal' : 'none'
  }
}
