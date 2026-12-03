import { runProcess } from '@orca/process-host'
import {
  buildAgyHeadlessCommand,
  formatAgyHeadlessCommandForLog,
  headlessAntigravityHandle,
  type AgyHeadlessCommandSpec
} from './antigravity-headless-command'
import {
  headlessAntigravitySessionLogPath,
  type HeadlessProcessResult
} from './antigravity-headless-archive'
import {
  activeHeadlessAntigravityRuns,
  defaultHeadlessConcurrencyPool,
  getActiveHeadlessAntigravityRun,
  HeadlessConcurrencyPool,
  stopActiveHeadlessAntigravityRun,
  type ActiveHeadlessAntigravityRun
} from './antigravity-headless-concurrency'
import {
  finalizeHeadlessAntigravityRun,
  reportUnexpectedHeadlessFailure,
  type HeadlessSettlementTarget
} from './antigravity-headless-settlement'

export {
  getActiveHeadlessAntigravityRun,
  HeadlessConcurrencyPool,
  headlessAntigravitySessionLogPath,
  stopActiveHeadlessAntigravityRun,
  type ActiveHeadlessAntigravityRun,
  type HeadlessProcessResult
}

const MAX_OUTPUT_BYTES = 8 * 1024 * 1024
const PROCESS_TIMEOUT_GRACE_MS = 30_000

export type HeadlessProcessSpawner = (args: {
  program: string
  args: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv
  stdinPayload: string | null
  timeoutMs: number
  signal: AbortSignal
}) => Promise<HeadlessProcessResult>

export async function spawnAgyHeadlessProcess(args: {
  program: string
  args: readonly string[]
  cwd: string
  env: NodeJS.ProcessEnv
  stdinPayload: string | null
  timeoutMs: number
  signal: AbortSignal
}): Promise<HeadlessProcessResult> {
  if (args.signal.aborted) {
    return { code: null, signal: null, stdout: '', stderr: '', timedOut: false, aborted: true }
  }
  try {
    const result = await runProcess({
      program: args.program,
      args: args.args,
      cwd: args.cwd,
      env: args.env,
      ...(args.stdinPayload !== null ? { input: args.stdinPayload } : {}),
      timeoutMs: args.timeoutMs,
      maxOutputBytes: MAX_OUTPUT_BYTES,
      signal: args.signal
    })
    return {
      code: result.code,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      timedOut: result.timedOut,
      aborted: args.signal.aborted
    }
  } catch (error) {
    return {
      code: null,
      signal: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      aborted: args.signal.aborted,
      spawnError: error instanceof Error ? error.message : String(error)
    }
  }
}

export type LaunchHeadlessAntigravityRunArgs = HeadlessSettlementTarget & {
  accountKey: string
  effort?: string | null
  printTimeoutSec?: number
  permissionArgs?: readonly string[]
  maxParallel: number
  pool?: HeadlessConcurrencyPool
  spawner?: HeadlessProcessSpawner
  sessionsRoot?: string
}

export type HeadlessRunLaunchReceipt = {
  handle: string
  commandSpec: AgyHeadlessCommandSpec
  commandLine: string
  logPath: string
  done: Promise<void>
}

/**
 * Starts one headless `agy -p` worker turn under the per-account concurrency cap, persists logs
 * and transcript archives, records `conversation_id`, and reports `worker_done` or `escalation`.
 */
export function launchHeadlessAntigravityRun(
  args: LaunchHeadlessAntigravityRunArgs
): HeadlessRunLaunchReceipt {
  const handle = headlessAntigravityHandle(args.dispatchId)
  const commandSpec = buildAgyHeadlessCommand({
    prompt: args.prompt,
    worktreePath: args.worktreePath,
    model: args.model,
    effort: args.effort,
    conversationId: args.conversationId,
    printTimeoutSec: args.printTimeoutSec,
    permissionArgs: args.permissionArgs
  })
  const commandLine = formatAgyHeadlessCommandForLog(args.program, commandSpec)
  const logPath = headlessAntigravitySessionLogPath(args.dispatchId, args.sessionsRoot)
  const abortController = new AbortController()
  const startedAt = Date.now()
  const pool = args.pool ?? defaultHeadlessConcurrencyPool
  const spawner = args.spawner ?? spawnAgyHeadlessProcess

  const active: ActiveHeadlessAntigravityRun = {
    dispatchId: args.dispatchId,
    accountKey: args.accountKey,
    abortController,
    startedAt,
    state: 'queued',
    done: Promise.resolve()
  }

  const execute = async (): Promise<void> => {
    let releaseSlot: (() => void) | null = null
    try {
      releaseSlot = await pool.acquire(args.accountKey, args.maxParallel, abortController.signal)
      active.state = 'running'
      const processResult = await spawner({
        program: args.program,
        args: commandSpec.args,
        cwd: args.worktreePath,
        env: args.env,
        stdinPayload: commandSpec.stdinPayload,
        timeoutMs: commandSpec.printTimeoutSec * 1000 + PROCESS_TIMEOUT_GRACE_MS,
        signal: abortController.signal
      })
      await finalizeHeadlessAntigravityRun({
        args,
        handle,
        commandSpec,
        commandLine,
        logPath,
        startedAt,
        processResult
      })
    } catch (error) {
      if (!abortController.signal.aborted) {
        reportUnexpectedHeadlessFailure(args, handle, logPath, error)
      }
    } finally {
      releaseSlot?.()
      if (activeHeadlessAntigravityRuns.get(args.dispatchId) === active) {
        activeHeadlessAntigravityRuns.delete(args.dispatchId)
      }
    }
  }

  active.done = execute()
  activeHeadlessAntigravityRuns.set(args.dispatchId, active)
  return { handle, commandSpec, commandLine, logPath, done: active.done }
}
