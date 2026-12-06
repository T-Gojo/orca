import { useCallback, useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  sessionPeersMutedHandles,
  toggleSessionPeersMuted,
  type SessionPeersSettingsFields
} from '../../../../../shared/session-peers/session-peers-settings'

// Fork (FORK.md §23): one machine's Connect sessions switch and kept-apart sessions, saved on that machine.

export type SessionPeersState = {
  /** False when the machine's Orca predates the feature (its settings carry no key for it). */
  supported: boolean
  enabled: boolean
  muted: ReadonlySet<string>
}

const UNKNOWN: SessionPeersState = { supported: false, enabled: false, muted: new Set() }

type SettingsReply = { settings: SessionPeersSettingsFields & Record<string, unknown> }

function readState(settings: SettingsReply['settings']): SessionPeersState {
  return {
    supported: 'sessionPeersEnabled' in settings,
    enabled: settings.sessionPeersEnabled === true,
    muted: new Set(sessionPeersMutedHandles(settings))
  }
}

export function useSessionPeersSettings(
  target: RuntimeClientTarget,
  reachable: boolean
): {
  state: SessionPeersState
  setEnabled: (enabled: boolean) => void
  setMuted: (handle: string, mute: boolean) => void
} {
  const [state, setState] = useState<SessionPeersState>(UNKNOWN)
  const targetKey = JSON.stringify(target)

  useEffect(() => {
    if (!reachable) {
      return
    }
    let cancelled = false
    void callRuntimeRpc<SettingsReply>(target, 'settings.get', undefined, { background: true })
      .then((reply) => {
        if (!cancelled) {
          setState(readState(reply.settings))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- targetKey covers target by value.
  }, [targetKey, reachable])

  const update = useCallback(
    (patch: SessionPeersSettingsFields, optimistic: SessionPeersState) => {
      setState(optimistic)
      void callRuntimeRpc<SettingsReply>(target, 'settings.update', patch)
        .then((reply) => setState(readState(reply.settings)))
        .catch(() => {})
    },
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- targetKey covers target by value.
    [targetKey]
  )

  const setEnabled = useCallback(
    (enabled: boolean) => update({ sessionPeersEnabled: enabled }, { ...state, enabled }),
    [state, update]
  )
  const setMuted = useCallback(
    (handle: string, mute: boolean) => {
      const muted = toggleSessionPeersMuted([...state.muted], handle, mute)
      update({ sessionPeersMutedHandles: muted }, { ...state, muted: new Set(muted) })
    },
    [state, update]
  )
  return { state, setEnabled, setMuted }
}
