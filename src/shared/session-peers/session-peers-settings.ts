/** Fork (FORK.md §23): live agent sessions see a short brief of what the others are doing. */
export type SessionPeersSettingsFields = {
  /** Fork: each agent session on this host gets the other live sessions' status with its prompts. Off by default. */
  sessionPeersEnabled?: boolean
  /** Fork: terminal handles on this host kept apart: they neither get the brief nor appear in it. */
  sessionPeersMutedHandles?: string[]
}

export const SESSION_PEERS_MUTED_LIMIT = 200

export function sessionPeersMutedHandles(settings: SessionPeersSettingsFields): string[] {
  return Array.isArray(settings.sessionPeersMutedHandles)
    ? settings.sessionPeersMutedHandles.filter((handle) => typeof handle === 'string')
    : []
}

/** The muted list with `handle` added or removed, newest kept within the limit. */
export function toggleSessionPeersMuted(
  muted: readonly string[],
  handle: string,
  mute: boolean
): string[] {
  const rest = muted.filter((entry) => entry !== handle)
  return (mute ? [...rest, handle] : rest).slice(-SESSION_PEERS_MUTED_LIMIT)
}
