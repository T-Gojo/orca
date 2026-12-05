import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { MachineResources } from '../../../../../shared/diagnostics/machine-resources-types'

// Fork (FORK.md §19): this machine and every paired machine, each read from its own runtime.

const POLL_MS = 3_000
const REMOTE_TIMEOUT_MS = 5_000

export type MachineResourceState =
  | { status: 'loading' }
  | { status: 'sampled'; data: MachineResources }
  | { status: 'unreachable' }
  | { status: 'update-required' }

export type MachineEntry = {
  key: string
  /** For the bounded machine list: `id` mirrors `key`, `label` the shown name. */
  id: string
  label: string
  target: RuntimeClientTarget
  /** Paired machine's saved name; null for this machine (named from its own reply). */
  name: string | null
  state: MachineResourceState
}

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

export function useMachineResources(active: boolean): {
  machines: MachineEntry[]
  refresh: () => void
} {
  const environments = useAppStore((s) => s.runtimeEnvironments)
  const targets = useMemo(
    () => [
      { key: 'local', id: 'local', label: '', target: { kind: 'local' } as const, name: null },
      ...environments.map((environment) => ({
        key: `env:${environment.id}`,
        id: `env:${environment.id}`,
        label: environment.name || environment.id,
        target: { kind: 'environment', environmentId: environment.id } as const,
        name: environment.name || environment.id
      }))
    ],
    [environments]
  )
  const [states, setStates] = useState<Record<string, MachineResourceState>>({})
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!active) {
      return
    }
    let cancelled = false
    const inFlight = new Set<string>()
    const poll = (): void => {
      for (const { key, target } of targets) {
        if (inFlight.has(key)) {
          continue
        }
        inFlight.add(key)
        callRuntimeRpc<MachineResources>(target, 'resources.machine', undefined, {
          timeoutMs: REMOTE_TIMEOUT_MS,
          background: true
        })
          .then(
            (data): MachineResourceState => ({ status: 'sampled', data }),
            (error: unknown): MachineResourceState =>
              hasCode(error, 'method_not_found')
                ? { status: 'update-required' }
                : { status: 'unreachable' }
          )
          .then((next) => {
            inFlight.delete(key)
            if (!cancelled) {
              setStates((prev) => ({ ...prev, [key]: next }))
            }
          })
      }
    }
    poll()
    const dispose = installWindowVisibilityInterval({
      run: poll,
      intervalMs: POLL_MS,
      slowWhileUnfocused: true
    })
    return () => {
      cancelled = true
      dispose()
    }
  }, [active, targets, tick])

  return {
    machines: targets.map((entry) => ({
      ...entry,
      state: states[entry.key] ?? { status: 'loading' }
    })),
    refresh: () => setTick((n) => n + 1)
  }
}
