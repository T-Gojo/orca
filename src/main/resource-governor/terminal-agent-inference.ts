import { enumerateHostProcesses } from '../memory/host-process-index'
import { collectSubtree, type ProcIndex } from '../memory/process-index'
import { recognizeAgentProcess } from '../../shared/agent-status/process/agent-process-recognition'
import type { TerminalAgent } from '../../shared/agent-status/identity/terminal-agent'

// Fork (FORK.md §19): name the CLI in a terminal Orca has no agent record for (an orphaned or hand-started
// session) from the processes running under its shell, so the Resources panel can show that CLI's logo.

/** A process sweep spawns ps/PowerShell; the panel polls every 3 s, so sweep at most this often. */
const SWEEP_MIN_INTERVAL_MS = 30_000
/** A shell can start or quit an agent later; re-check each terminal after this long. */
const ANSWER_TTL_MS = 60_000

type Answer = { agent: TerminalAgent | null; at: number }
const answers = new Map<number, Answer>()
let lastSweepAt = 0

export function agentUnderShell(index: ProcIndex, shellPid: number): TerminalAgent | null {
  for (const pid of collectSubtree(index, shellPid)) {
    const hit = recognizeAgentProcess(index.byPid.get(pid)?.name)
    if (hit) {
      return hit.agent
    }
  }
  return null
}

/** Agent per shell PID; unknown until a sweep has looked, which happens at most every 30 s. */
export async function inferTerminalAgents(
  shellPids: readonly number[],
  now: number = Date.now()
): Promise<ReadonlyMap<number, TerminalAgent | null>> {
  const live = new Set(shellPids)
  for (const pid of answers.keys()) {
    if (!live.has(pid)) {
      answers.delete(pid)
    }
  }
  const stale = shellPids.filter((pid) => {
    const answer = answers.get(pid)
    return !answer || now - answer.at >= ANSWER_TTL_MS
  })
  if (stale.length > 0 && now - lastSweepAt >= SWEEP_MIN_INTERVAL_MS) {
    lastSweepAt = now
    const index = await enumerateHostProcesses({ withNames: true, trackCpu: false }).catch(
      () => null
    )
    if (index) {
      for (const pid of stale) {
        answers.set(pid, { agent: agentUnderShell(index, pid), at: now })
      }
    }
  }
  const result = new Map<number, TerminalAgent | null>()
  for (const pid of shellPids) {
    result.set(pid, answers.get(pid)?.agent ?? null)
  }
  return result
}
