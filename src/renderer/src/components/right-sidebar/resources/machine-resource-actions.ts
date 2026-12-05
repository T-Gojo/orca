import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { MachineResourceRow } from '../../../../../shared/diagnostics/machine-resources-types'

// Fork (FORK.md §19): close a row through Orca's own stop paths on the machine that runs it.

/** CPU at or above this, or terminal output this recent, marks a row as working right now. */
const ACTIVE_CPU_PERCENT = 3
const ACTIVE_OUTPUT_MS = 15_000

export function isRowActive(row: MachineResourceRow, now: number): boolean {
  return (
    row.cpu >= ACTIVE_CPU_PERCENT ||
    (row.lastOutputAt !== null && now - row.lastOutputAt < ACTIVE_OUTPUT_MS)
  )
}

export function canCloseRow(row: MachineResourceRow, target: RuntimeClientTarget): boolean {
  if (row.kind === 'chat') {
    return true
  }
  if (row.kind === 'terminal') {
    return row.handle !== undefined || target.kind === 'local'
  }
  return false
}

/** Ends a terminal (its whole process tree) or stops a chat's agent (the chat resumes on its next message). */
export async function closeRow(
  row: MachineResourceRow,
  target: RuntimeClientTarget
): Promise<void> {
  if (row.kind === 'terminal') {
    if (row.handle !== undefined) {
      await callRuntimeRpc(target, 'terminal.close', { terminal: row.handle })
      return
    }
    if (target.kind === 'local') {
      await window.api.pty.kill(row.id)
    }
    return
  }
  if (row.kind === 'chat') {
    await callRuntimeRpc(target, 'resources.releaseChat', { sessionId: row.id })
  }
}

/** For a chat still working after a release: end it now (its record stays, so it can be reopened). */
export async function forceStopChat(
  row: MachineResourceRow,
  target: RuntimeClientTarget
): Promise<void> {
  await callRuntimeRpc(target, 'agentSession.close', { sessionId: row.id })
}
