import type { BackgroundTaskShellRecord } from '../../shared/delegation/background-tasks-types'

/** Fork: live step rate per background shell across panel polls (FORK.md §13). */

const STEP_SAMPLE_WINDOW_MS = 10 * 60_000
const MIN_STEP_SAMPLE_SPAN_MS = 20_000
const stepSamplesByShellId = new Map<string, { at: number; done: number }[]>()

/** Paces from the last ~10 minutes of steps so cached/skipped steps at resume don't distort the rate. */
export function attachStepVelocity(shells: BackgroundTaskShellRecord[], nowMs: number): void {
  const live = new Set<string>()
  for (const shell of shells) {
    const done = shell.progress?.completedSteps
    if (shell.state !== 'running' || done === null || done === undefined || !shell.progress) {
      continue
    }
    live.add(shell.id)
    const samples = (stepSamplesByShellId.get(shell.id) ?? []).filter(
      (sample) => nowMs - sample.at <= STEP_SAMPLE_WINDOW_MS && sample.done <= done
    )
    if (samples.at(-1)?.done !== done) {
      samples.push({ at: nowMs, done })
    }
    stepSamplesByShellId.set(shell.id, samples)
    const first = samples[0]
    const last = samples.at(-1)
    if (first && last && last.at - first.at >= MIN_STEP_SAMPLE_SPAN_MS && last.done > first.done) {
      shell.progress.stepsPerMinute = ((last.done - first.done) * 60_000) / (last.at - first.at)
    }
  }
  for (const id of stepSamplesByShellId.keys()) {
    if (!live.has(id)) {
      stepSamplesByShellId.delete(id)
    }
  }
}
