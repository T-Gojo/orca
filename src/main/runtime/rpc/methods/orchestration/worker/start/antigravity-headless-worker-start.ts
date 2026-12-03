import {
  getAntigravityHeadlessConfig,
  isAntigravityHeadlessMode
} from '../../../../../../antigravity/antigravity-headless-mode'
import { headlessAntigravityHandle } from '../../../../../../antigravity/antigravity-headless-command'
import { launchHeadlessAntigravityRun } from '../../../../../../antigravity/antigravity-headless-runner'
import { antigravityCommandName } from '../../../../../../rate-limits/providers/antigravity/antigravity-usage-command'
import { resolveAntigravityHostProgram } from '../../../../../../rate-limits/providers/antigravity/antigravity-usage-host-program'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import {
  prepareWorkerStartCard,
  recordWorkerStartOutcome
} from '../../../../../orchestration/workers/launch/worker-start-card'
import { resolveDispatchCallerWorktreeId } from '../../orchestration-caller-workspace'
import {
  closeFailedSetupOnceRetryReady,
  releaseRetriedWorkerTerminal
} from '../release/retried-worker-terminal-release'
import {
  readHeadlessFollowUpConversationId,
  resolveHeadlessPermissionArgs,
  resolvePinnedHeadlessAccount
} from './antigravity-headless-worker-lifecycle'
import { resolveWorkerConfiguredAgentParams } from './launch/worker-configured-agent-preflight'
import { prepareLocalWorkerStart } from './launch/worker-start-validation'
import { createLocalWorkerStartDispatch } from './local-worker-start-dispatch'
import { startLocalWorker as startUpstreamLocalWorker } from './local-worker-start'
import { resolveExistingWorkerWorkspace } from './placement/folder-worktree-placement'
import type { WorkerEffect } from './placement/worker-placement-topology'
import { EXISTING_WORKTREE_SETUP } from './placement/worker-start-agent-placement'
import {
  createWorkerWorktree,
  resolveWorkerWorktreeCreationTarget
} from './placement/worker-worktree-creation'
import { failWorkerStartWithReceipt } from './worker-start-receipt'
import {
  refuseUnmatchedWorkerSelector,
  workerStartTargetLabel
} from './worker-start-selector-refusal'

type LocalWorkerStartArgs = Parameters<typeof startUpstreamLocalWorker>[0]

/**
 * Fork: wraps upstream `startLocalWorker` so Antigravity starts run as single headless `agy -p`
 * processes when `antigravity.delegationMode = "headless"`, leaving `local-worker-start.ts` untouched (FORK.md §17).
 */
export async function startLocalWorker(args: LocalWorkerStartArgs): Promise<unknown> {
  if (!isAntigravityHeadlessMode() || args.params.terminal) {
    return startUpstreamLocalWorker(args)
  }
  const { runtime, db, params, callerSession } = args
  const requestedWorktree = params.worktree ?? 'current'
  const createsWorktree = requestedWorktree === 'new-child' || requestedWorktree === 'new-top-level'
  const creationTargetFor = (callerWorktreeId: string) =>
    resolveWorkerWorktreeCreationTarget({
      runtime,
      requestedWorktree,
      repo: params.repo,
      callerWorktreeId,
      crossStoreParent: params.crossStoreParent
    })
  const coordinatorWorktreeId = await refuseUnmatchedWorkerSelector(
    { flag: '--from', value: params.from },
    () => resolveDispatchCallerWorktreeId(runtime, params.from, callerSession)
  )
  const existingWorktree =
    requestedWorktree === 'current' ? `id:${coordinatorWorktreeId}` : requestedWorktree
  const targetLabel = workerStartTargetLabel({ ...params, createsWorktree, requestedWorktree })
  const launchParams = await refuseUnmatchedWorkerSelector(targetLabel, () =>
    resolveWorkerConfiguredAgentParams(runtime, params, async () =>
      createsWorktree
        ? { repo: (await creationTargetFor(coordinatorWorktreeId)).repoSelector }
        : { worktree: existingWorktree }
    )
  )
  const { agent, launch } = prepareLocalWorkerStart({
    params: launchParams,
    createsWorktree,
    runtime,
    openCodeModelLaunchSupported: false
  })
  if (agent !== 'antigravity') {
    return startUpstreamLocalWorker(args)
  }

  const recordStart = prepareWorkerStartCard(runtime, callerSession)
  const creationTarget = createsWorktree
    ? await creationTargetFor(coordinatorWorktreeId)
    : undefined
  let resolvedWorktree = await refuseUnmatchedWorkerSelector(targetLabel, () =>
    resolveExistingWorkerWorkspace(runtime, creationTarget, existingWorktree)
  )
  const run = args.bindRun()
  const started = createLocalWorkerStartDispatch(args, {
    params,
    run,
    requestedWorktree,
    createsWorktree,
    mode: args.mode,
    resolvedWorktreeId: resolvedWorktree?.id,
    repoSelector: creationTarget?.repoSelector,
    agent,
    launchReceipt: launch.receipt
  })
  releaseRetriedWorkerTerminal(runtime, db, params)
  const effects: WorkerEffect[] = []
  const task = started.task
  if (resolvedWorktree) {
    effects.push(
      { kind: 'worktree', action: 'reused', id: resolvedWorktree.id },
      { kind: 'setup', action: 'not_applicable', state: 'not_applicable' }
    )
  }
  const handle = headlessAntigravityHandle(started.dispatch.id)
  let outcome: unknown
  try {
    if (creationTarget) {
      const created = await createWorkerWorktree({
        runtime,
        db,
        dispatchId: started.dispatch.id,
        requestedWorktree,
        target: creationTarget,
        params,
        agent: 'antigravity',
        withAgentTerminal: false,
        effects
      })
      resolvedWorktree = created.worktree
    }
    if (!resolvedWorktree?.path) {
      throw new OrchestrationError(
        'invalid_argument',
        'Could not resolve a local worktree path for headless Antigravity worker.'
      )
    }
    const account = await resolvePinnedHeadlessAccount(runtime, params.account)
    const resolvedProgram = await resolveAntigravityHostProgram(antigravityCommandName(), {
      platform: process.platform,
      env: account.env
    })
    if (resolvedProgram.kind !== 'found') {
      throw new OrchestrationError(
        'worker_agent_unavailable',
        resolvedProgram.kind === 'missing'
          ? 'Antigravity CLI (`agy`) was not found on this machine.'
          : resolvedProgram.message
      )
    }
    const conversationId = readHeadlessFollowUpConversationId(db, args.followUp)
    const config = getAntigravityHeadlessConfig()
    effects.push({ kind: 'terminal', role: 'agent', action: 'created', id: handle })
    db.prepareStartingWorkerAuthority({
      dispatchId: started.dispatch.id,
      handle,
      paneKey: null,
      processIncarnation: handle,
      worktreeId: resolvedWorktree.id,
      effects,
      setupState: EXISTING_WORKTREE_SETUP.state,
      hostScope: JSON.stringify({ kind: 'local' }),
      terminalOwnership: 'created'
    })
    effects.push({ kind: 'dispatch_input', role: 'agent', id: handle, state: 'accepted' })
    db.markWorkerDispatchReady(started.dispatch.id, effects)

    const launched = launchHeadlessAntigravityRun({
      db,
      notify: (toHandle, messageType) => runtime.notifyMessageArrived(toHandle, messageType),
      dispatchId: started.dispatch.id,
      runId: run.id,
      taskId: task.id,
      prompt: task.spec,
      worktreeId: resolvedWorktree.id,
      worktreePath: resolvedWorktree.path,
      accountKey: account.accountKey,
      accountLabel: account.accountLabel,
      program: resolvedProgram.program,
      env: account.env,
      model: params.model ?? launch.receipt.effective?.model ?? launch.receipt.requested.model,
      effort: params.effort ?? launch.receipt.effective?.effort ?? launch.receipt.requested.effort,
      conversationId,
      permissionArgs: resolveHeadlessPermissionArgs(runtime),
      maxParallel: config.headlessMaxParallel,
      homeDir: account.homeDir
    })
    outcome = {
      runId: run.id,
      taskId: task.id,
      dispatchId: started.dispatch.id,
      state: 'ready',
      stage: 'input_accepted',
      terminalHandle: handle,
      worktreeId: resolvedWorktree.id,
      setup: EXISTING_WORKTREE_SETUP,
      launch: launch.receipt,
      mode: args.mode,
      timeoutMs: params.timeoutMs ?? 60_000,
      effects,
      residualResources: [],
      headless: {
        mode: 'headless',
        account: account.accountLabel,
        conversationId,
        commandLine: launched.commandLine,
        inputMode: launched.commandSpec.inputMode,
        logPath: launched.logPath
      }
    }
  } catch (error) {
    outcome = await failWorkerStartWithReceipt({
      runtime,
      structuredSession: null,
      db,
      runId: run.id,
      taskId: task.id,
      dispatchId: started.dispatch.id,
      failedStage: 'terminal_create',
      error,
      setup: EXISTING_WORKTREE_SETUP,
      launch: launch.receipt,
      mode: args.mode
    })
  }
  closeFailedSetupOnceRetryReady(runtime, db, params.retryOf, outcome)
  recordWorkerStartOutcome(recordStart, outcome, {
    reusedTerminal: false,
    dispatchId: started.dispatch.id,
    taskId: task.id,
    workerAddress: handle,
    task: task.spec,
    agent,
    followUp: args.followUp && { of: args.followUp.of, reopened: false }
  })
  return outcome
}
