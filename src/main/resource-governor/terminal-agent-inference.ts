import { readlink } from 'node:fs/promises'
import { runProcess } from '@orca/process-host'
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

// Native installs run a binary named for its version (`…/claude/versions/2.1.337`); its folder names the agent.
const VERSION_NAME_RE = /^\d+(?:\.\d+)+/
const VERSIONED_PATH_RE = /(?:^|\/)([^/]+)\/versions\/\d[^/]*$/

async function executablePath(pid: number): Promise<string | undefined> {
  if (process.platform === 'linux') {
    return readlink(`/proc/${pid}/exe`).catch(() => undefined)
  }
  if (process.platform !== 'darwin') {
    return undefined
  }
  const result = await runProcess({
    program: 'ps',
    args: ['-o', 'comm=', '-p', String(pid)],
    timeoutMs: 2_000
  }).catch(() => null)
  return result?.code === 0 ? result.stdout.trim() : undefined
}

export async function agentUnderShell(
  index: ProcIndex,
  shellPid: number
): Promise<TerminalAgent | null> {
  const versioned: number[] = []
  for (const pid of collectSubtree(index, shellPid)) {
    const name = index.byPid.get(pid)?.name
    const hit = recognizeAgentProcess(name)
    if (hit) {
      return hit.agent
    }
    if (name && VERSION_NAME_RE.test(name)) {
      versioned.push(pid)
    }
  }
  for (const pid of versioned) {
    // Linux gives the binary's path; macOS gives the name it was launched as (`claude`).
    const path = (await executablePath(pid)) ?? ''
    const hit = recognizeAgentProcess(VERSIONED_PATH_RE.exec(path)?.[1] ?? path)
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
        answers.set(pid, { agent: await agentUnderShell(index, pid), at: now })
      }
    }
  }
  const result = new Map<number, TerminalAgent | null>()
  for (const pid of shellPids) {
    result.set(pid, answers.get(pid)?.agent ?? null)
  }
  return result
}
