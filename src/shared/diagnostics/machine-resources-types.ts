import type { HostMemory, ProcessMemoryMetric } from './process-stats-types'

// Fork (FORK.md §19): one machine's own RAM picture, read the same way locally and from a paired machine.

export type MachineResourceRowKind = 'terminal' | 'chat' | 'other-agents'

export type MachineResourceRow = {
  kind: MachineResourceRowKind
  /** PTY id for terminals, agent session id for chats; `other-agents` for the unattributed agent total. */
  id: string
  /** Runtime terminal handle (closes the terminal); absent when the PTY is not in the terminal list. */
  handle?: string
  worktreeId: string | null
  workspace: string | null
  project: string | null
  title: string
  /** Agent id such as `claude`, when known. */
  agent: string | null
  memory: number
  cpu: number
  lastOutputAt: number | null
}

export type MachineResources = {
  machine: { hostname: string; platform: NodeJS.Platform }
  host: HostMemory
  orcaApp: { memory: number; cpu: number }
  rows: MachineResourceRow[]
  processMemoryMetric: ProcessMemoryMetric
  collectedAt: number
}

export type MachineChatReleaseResult = { released: boolean }
