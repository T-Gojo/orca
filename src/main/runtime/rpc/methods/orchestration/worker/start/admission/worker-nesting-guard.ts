import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'

/** Fork (FORK.md §8): workers do their task themselves; only the user's own coordinator fans out.
 *  A worker can still read, ask, and message sibling workers; set ORCA_ALLOW_NESTED_WORKERS=1 to opt out. */
export function assertWorkerMayNotStartWorkers(
  callerWorkerDispatch: unknown,
  followUp: unknown,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (!callerWorkerDispatch || followUp) {
    return
  }
  if (env.ORCA_ALLOW_NESTED_WORKERS === '1') {
    return
  }
  throw new OrchestrationError(
    'invalid_argument',
    'Workers cannot start more workers: do this task yourself. You can still read other workers with `orca orchestration check` and message them with `orca orchestration send`/`ask`. No effects were applied.',
    { effectsApplied: false }
  )
}
