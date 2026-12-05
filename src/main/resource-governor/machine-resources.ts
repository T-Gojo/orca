import { hostname } from 'node:os'
import type { MemorySnapshot } from '../../shared/diagnostics/process-stats-types'
import type {
  MachineResourceRow,
  MachineResources
} from '../../shared/diagnostics/machine-resources-types'
import type { RuntimeTerminalSummary } from '../../shared/terminal/runtime/runtime-terminal-contracts'

// Fork (FORK.md §19): join this machine's memory sample with its terminal list so every paired
// window can show which terminal or chat holds the RAM, by name, and close it.

const TERMINAL_LIST_LIMIT = 500

export type MachineResourcesRuntime = {
  getMemorySnapshot(): Promise<MemorySnapshot>
  listTerminals(
    worktreeSelector?: string,
    limit?: number
  ): Promise<{ terminals: RuntimeTerminalSummary[] }>
}

export async function readMachineResources(
  runtime: MachineResourcesRuntime
): Promise<MachineResources> {
  const [snapshot, terminals] = await Promise.all([
    runtime.getMemorySnapshot(),
    runtime.listTerminals(undefined, TERMINAL_LIST_LIMIT).catch(() => ({ terminals: [] }))
  ])
  return buildMachineResources(snapshot, terminals.terminals, {
    hostname: hostname(),
    platform: process.platform
  })
}

export function buildMachineResources(
  snapshot: MemorySnapshot,
  terminals: readonly RuntimeTerminalSummary[],
  machine: MachineResources['machine']
): MachineResources {
  const terminalsByPty = new Map<string, RuntimeTerminalSummary>()
  for (const terminal of terminals) {
    if (terminal.ptyId) {
      terminalsByPty.set(terminal.ptyId, terminal)
    }
  }
  const rows: MachineResourceRow[] = []
  let chatMemory = 0
  let chatCpu = 0
  for (const wt of snapshot.worktrees) {
    const place = { worktreeId: wt.worktreeId, workspace: wt.worktreeName, project: wt.repoName }
    for (const session of wt.sessions) {
      const terminal = terminalsByPty.get(session.sessionId)
      rows.push({
        kind: 'terminal',
        id: session.sessionId,
        ...(terminal ? { handle: terminal.handle } : {}),
        ...place,
        title: terminal?.paneTitle || terminal?.title || terminal?.agentIdentity || 'Terminal',
        agent: terminal?.agentIdentity ?? null,
        memory: session.memory,
        cpu: session.cpu,
        lastOutputAt: terminal?.lastOutputAt ?? null
      })
    }
    for (const chat of wt.chats ?? []) {
      chatMemory += chat.memory
      chatCpu += chat.cpu
      rows.push({
        kind: 'chat',
        id: chat.agentSessionId,
        ...place,
        title: chat.name || chat.agent,
        agent: chat.agent,
        memory: chat.memory,
        cpu: chat.cpu,
        lastOutputAt: null
      })
    }
  }
  // Agent processes outside any listed chat (headless workers, bots); shown so the total adds up.
  const otherMemory = (snapshot.agentProcesses?.memory ?? 0) - chatMemory
  if (otherMemory > 1024 * 1024) {
    rows.push({
      kind: 'other-agents',
      id: 'other-agents',
      worktreeId: null,
      workspace: null,
      project: null,
      title: 'Other agent processes',
      agent: null,
      memory: otherMemory,
      cpu: Math.max(0, (snapshot.agentProcesses?.cpu ?? 0) - chatCpu),
      lastOutputAt: null
    })
  }
  rows.sort((a, b) => b.memory - a.memory)
  return {
    machine,
    host: snapshot.host,
    orcaApp: { memory: snapshot.app.memory, cpu: snapshot.app.cpu },
    rows,
    processMemoryMetric: snapshot.processMemoryMetric,
    collectedAt: snapshot.collectedAt
  }
}
