import { homedir } from 'node:os'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { recordWorkerResumeSession } from '../runtime/orchestration/db/dispatch-context/worker-follow-up-lineage'
import { dispatchReportMailbox } from '../runtime/orchestration/workers/reports/dispatch-report-mailbox'
import { escalateWorkerFailure } from '../runtime/orchestration/workers/reports/worker-failure-escalation'
import { reconcileLifecycleMessage } from '../runtime/orchestration/workers/lifecycle/lifecycle-reconciliation'
import {
  parseAgyHeadlessStdout,
  type AgyHeadlessCommandSpec,
  type AgyHeadlessResult
} from './antigravity-headless-command'
import {
  buildHeadlessArchiveSnapshot,
  formatHeadlessUsageLine,
  persistHeadlessLog,
  releaseHeadlessResource,
  resolveNativeAgyTranscriptPath,
  type HeadlessProcessResult
} from './antigravity-headless-archive'

const RESULT_SUMMARY_MAX_CHARS = 4_000

export type HeadlessSettlementTarget = {
  db: OrchestrationDb
  notify: (handle: string, messageType: string) => void
  dispatchId: string
  runId: string
  taskId: string
  prompt: string
  worktreeId: string
  worktreePath: string
  accountLabel: string
  program: string
  env: NodeJS.ProcessEnv
  model?: string | null
  conversationId?: string | null
  homeDir?: string
}

function clipText(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text
}

function describeHeadlessFailure(
  result: HeadlessProcessResult,
  parsed: AgyHeadlessResult | null
): string {
  if (result.spawnError) {
    return `Could not start agy: ${result.spawnError}`
  }
  if (result.timedOut) {
    return 'Headless agy process timed out.'
  }
  if (parsed?.error) {
    return `agy reported ${parsed.status}: ${parsed.error}`
  }
  if (parsed && parsed.status.toUpperCase() !== 'SUCCESS') {
    const body = parsed.response.trim()
    return body
      ? `agy ended with status ${parsed.status}: ${body}`
      : `agy ended with status ${parsed.status}.`
  }
  const stderr = result.stderr.trim()
  if (result.code !== 0) {
    return stderr
      ? `agy exited with code ${result.code}: ${clipText(stderr, 1_000)}`
      : `agy exited with code ${result.code}.`
  }
  return 'agy exited 0 without returning a valid JSON result envelope.'
}

export async function finalizeHeadlessAntigravityRun(ctx: {
  args: HeadlessSettlementTarget
  handle: string
  commandSpec: AgyHeadlessCommandSpec
  commandLine: string
  logPath: string
  startedAt: number
  processResult: HeadlessProcessResult
}): Promise<void> {
  const { args, handle, commandSpec, commandLine, logPath, startedAt, processResult } = ctx
  const completedAt = Date.now()
  const parsed = parseAgyHeadlessStdout(processResult.stdout, commandSpec.inputMode)
  const conversationId = parsed?.conversationId ?? args.conversationId ?? null
  const succeeded =
    !processResult.aborted &&
    !processResult.timedOut &&
    !processResult.spawnError &&
    processResult.code === 0 &&
    parsed !== null &&
    parsed.status.toUpperCase() === 'SUCCESS'
  const errorSummary = succeeded ? null : describeHeadlessFailure(processResult, parsed)

  await persistHeadlessLog(logPath, {
    dispatchId: args.dispatchId,
    runId: args.runId,
    taskId: args.taskId,
    worktreeId: args.worktreeId,
    worktreePath: args.worktreePath,
    account: args.accountLabel,
    command: args.program,
    args: commandSpec.args,
    commandLine,
    inputMode: commandSpec.inputMode,
    conversationId,
    status:
      parsed?.status ??
      (processResult.timedOut ? 'TIMEOUT' : processResult.aborted ? 'ABORTED' : 'ERROR'),
    response: parsed?.response ?? '',
    error: errorSummary,
    usage: parsed?.usage ?? null,
    durationSeconds: parsed?.durationSeconds ?? (completedAt - startedAt) / 1000,
    numTurns: parsed?.numTurns ?? null,
    exitCode: processResult.code,
    signal: processResult.signal,
    timedOut: processResult.timedOut,
    aborted: processResult.aborted,
    stdout: processResult.stdout,
    stderr: processResult.stderr,
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date(completedAt).toISOString()
  })

  const effectiveHome =
    args.homeDir ??
    (typeof args.env.HOME === 'string' && args.env.HOME.length > 0 ? args.env.HOME : homedir())
  const transcriptPath = await resolveNativeAgyTranscriptPath(conversationId, effectiveHome)
  const archiveSnapshot = buildHeadlessArchiveSnapshot({
    dispatchId: args.dispatchId,
    handle,
    prompt: args.prompt,
    startedAt,
    completedAt,
    model: args.model ?? null,
    parsed,
    processResult,
    errorSummary
  })

  const dispatch = args.db.getDispatchContextById(args.dispatchId)
  const resource = args.db.getWorkerTerminalResourceByOwner(args.dispatchId)
  if (resource && conversationId) {
    recordWorkerResumeSession(args.db, resource.id, {
      agent: 'antigravity',
      paneKey: handle,
      processIncarnation: handle,
      observedAt: completedAt,
      providerSession: {
        key: 'conversation_id',
        id: conversationId,
        cwd: args.worktreePath,
        ...(transcriptPath ? { transcriptPath } : {})
      },
      connectionId: null
    })
  }
  if (processResult.aborted || !dispatch || dispatch.status !== 'dispatched') {
    releaseHeadlessResource(args.db, args.dispatchId, handle, archiveSnapshot)
    return
  }

  if (succeeded && parsed) {
    const mailbox = dispatchReportMailbox(args.db, dispatch)
    const usageText = formatHeadlessUsageLine(parsed.usage)
    const msg = args.db.insertMessage({
      from: handle,
      to: mailbox,
      subject: 'Headless Antigravity worker finished',
      body: [
        parsed.response.trim() || '(empty response)',
        '',
        '---',
        `Antigravity headless run (${args.accountLabel})`,
        ...(conversationId ? [`conversation_id: ${conversationId}`] : []),
        ...(usageText ? [`usage: ${usageText}`] : []),
        `log: ${logPath}`
      ].join('\n'),
      type: 'worker_done',
      priority: 'normal',
      payload: JSON.stringify({
        taskId: args.taskId,
        dispatchId: args.dispatchId,
        outcome: 'succeeded',
        result: clipText(parsed.response.trim() || 'Completed', RESULT_SUMMARY_MAX_CHARS),
        conversationId,
        usage: parsed.usage,
        durationSeconds: parsed.durationSeconds,
        numTurns: parsed.numTurns,
        headless: true,
        account: args.accountLabel,
        logPath
      }),
      runId: args.runId,
      senderDispatchId: args.dispatchId
    })
    reconcileLifecycleMessage(args.db, msg)
    releaseHeadlessResource(args.db, args.dispatchId, handle, archiveSnapshot)
    args.notify(msg.to_handle, msg.type)
    return
  }

  const detail = errorSummary ?? 'Headless Antigravity run failed.'
  args.db.settleWorkerReport({
    taskId: args.taskId,
    dispatchId: args.dispatchId,
    outcome: 'failed',
    result: clipText(detail, RESULT_SUMMARY_MAX_CHARS)
  })
  releaseHeadlessResource(args.db, args.dispatchId, handle, archiveSnapshot)
  escalateWorkerFailure(
    args.db,
    dispatch,
    {
      from: handle,
      mailbox: () => dispatchReportMailbox(args.db, dispatch),
      describe: (task) => ({
        subject: 'Headless Antigravity worker failed',
        body: [
          `Headless Antigravity worker for ${task} failed on pinned account "${args.accountLabel}".`,
          '',
          detail,
          ...(conversationId ? ['', `conversation_id: ${conversationId}`] : []),
          `log: ${logPath}`
        ].join('\n')
      }),
      payload: {
        dispatchId: args.dispatchId,
        taskId: args.taskId,
        handle,
        conversationId,
        status: parsed?.status ?? (processResult.timedOut ? 'TIMEOUT' : 'ERROR'),
        error: detail,
        exitCode: processResult.code,
        timedOut: processResult.timedOut,
        usage: parsed?.usage ?? null,
        headless: true,
        account: args.accountLabel,
        logPath
      }
    },
    args.notify
  )
}

export function reportUnexpectedHeadlessFailure(
  args: HeadlessSettlementTarget,
  handle: string,
  logPath: string,
  error: unknown
): void {
  const detail = error instanceof Error ? error.message : String(error)
  const dispatch = args.db.getDispatchContextById(args.dispatchId)
  if (!dispatch || dispatch.status !== 'dispatched') {
    return
  }
  args.db.settleWorkerReport({
    taskId: args.taskId,
    dispatchId: args.dispatchId,
    outcome: 'failed',
    result: clipText(detail, RESULT_SUMMARY_MAX_CHARS)
  })
  escalateWorkerFailure(
    args.db,
    dispatch,
    {
      from: handle,
      mailbox: () => dispatchReportMailbox(args.db, dispatch),
      describe: (task) => ({
        subject: 'Headless Antigravity worker failed',
        body: `Headless Antigravity worker for ${task} failed before finishing: ${detail}`
      }),
      payload: {
        dispatchId: args.dispatchId,
        taskId: args.taskId,
        handle,
        error: detail,
        headless: true,
        account: args.accountLabel,
        logPath
      }
    },
    args.notify
  )
}
