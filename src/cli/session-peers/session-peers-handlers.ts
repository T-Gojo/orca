import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CommandHandler } from '../dispatch/dispatch'
import type { RuntimeClient } from '../runtime/client'
import { getOptionalStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { writeStdoutLine } from '../output/stdout-line'
import { readWorktreePsAcrossServers } from '../workspaces/worktree-ps-fleet'
import { WORKTREE_PS_SINCE_READ_LIMIT } from '../workspaces/worktree-ps-recent'
import { parseExecutionHostId } from '../../shared/execution-host/execution-host'
import { listEnvironments } from '../../shared/remote-runtime/host-store/runtime-environment-store'
import { getDefaultUserDataPath } from '../runtime/profile/metadata'
import type { RuntimeWorktreePsResult } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import {
  capSessionPeerLines,
  collectSessionPeers,
  SESSION_PEERS_HEADER,
  type SessionPeer
} from '../../shared/session-peers/session-peers-brief'
import {
  sessionPeersMutedHandles,
  type SessionPeersSettingsFields
} from '../../shared/session-peers/session-peers-settings'

// Fork (FORK.md §23): `orca peers` — what the other live agent sessions (this machine and paired ones) are doing.

// A prompt hook must answer fast: an unreachable paired machine falls back to this machine's sessions.
const HOOK_FLEET_TIMEOUT_MS = 4_000

export async function readWorkspaces(
  client: RuntimeClient,
  hook: boolean
): Promise<RuntimeWorktreePsResult['worktrees']> {
  const params = { limit: WORKTREE_PS_SINCE_READ_LIMIT }
  const fleet = readWorktreePsAcrossServers(client, params).then((reply) => reply.result.worktrees)
  if (!hook) {
    return fleet
  }
  const local = (): Promise<RuntimeWorktreePsResult['worktrees']> =>
    client
      .call<RuntimeWorktreePsResult>('worktree.ps', params)
      .then((reply) => reply.result.worktrees)
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), HOOK_FLEET_TIMEOUT_MS)
  })
  const first = await Promise.race([fleet.catch(() => null), timeout])
  clearTimeout(timer)
  return first ?? local()
}

export async function hostLabeler(): Promise<(hostId: string | undefined) => string> {
  const environments = await listEnvironments(getDefaultUserDataPath()).catch(() => [])
  const names = new Map<string, string>(
    environments.map((environment): [string, string] => [environment.id, environment.name])
  )
  const self = hostname().replace(/\.local$/, '')
  return (hostId) => {
    const host = hostId ? parseExecutionHostId(hostId) : null
    if (host?.kind === 'runtime') {
      return names.get(host.environmentId) || host.environmentId
    }
    return !hostId || hostId === 'local' ? self : hostId
  }
}

// What a line says, without its clock, so a re-read shows only sessions whose work moved on.
function signature(peer: SessionPeer): string {
  return JSON.stringify([peer.key, peer.state, peer.task, peer.now, peer.said])
}

function signatureKey(entry: string): string {
  const parsed: unknown = JSON.parse(entry)
  return Array.isArray(parsed) && typeof parsed[0] === 'string' ? parsed[0] : ''
}

/** Peers whose status changed since this session's last brief, and how many stayed or ended. */
async function changedSince(
  session: string,
  peers: readonly SessionPeer[]
): Promise<{ changed: SessionPeer[]; unchanged: number; ended: number; first: boolean }> {
  const dir = join(tmpdir(), 'orca-session-peers')
  const file = join(dir, session)
  const previous = await readFile(file, 'utf8')
    .then((text): unknown => JSON.parse(text))
    .then((value) =>
      Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : null
    )
    .catch(() => null)
  const signatures = peers.map(signature)
  await mkdir(dir, { recursive: true })
  await writeFile(file, JSON.stringify(signatures))
  if (!previous) {
    return { changed: [...peers], unchanged: 0, ended: 0, first: true }
  }
  const before = new Set(previous)
  const nowKeys = new Set(peers.map((peer) => peer.key))
  const ended = new Set(previous.map(signatureKey).filter((key) => !nowKeys.has(key))).size
  const changed = peers.filter((_peer, index) => !before.has(signatures[index]))
  return { changed, unchanged: peers.length - changed.length, ended, first: false }
}

export function selfFromEnv(): { paneKey?: string; handle?: string; worktreeId?: string } {
  const pick = (name: string): string | undefined => process.env[name] || undefined
  return {
    paneKey: pick('ORCA_PANE_KEY'),
    handle: pick('ORCA_TERMINAL_HANDLE'),
    worktreeId: pick('ORCA_WORKTREE_ID')
  }
}

export const SESSION_PEERS_HANDLERS: Record<string, CommandHandler> = {
  peers: async ({ client, flags, json }) => {
    const hook = flags.has('hook')
    const settingsReply = await client.call<{ settings: SessionPeersSettingsFields }>(
      'settings.get'
    )
    const settings = settingsReply.result.settings
    const self = selfFromEnv()
    const muted = new Set(sessionPeersMutedHandles(settings))
    // A hook speaks only when the user connected sessions, and never into a session kept apart.
    if (
      hook &&
      (settings.sessionPeersEnabled !== true || (self.handle && muted.has(self.handle)))
    ) {
      return
    }
    const now = Date.now()
    const [workspaces, hostLabel] = await Promise.all([readWorkspaces(client, hook), hostLabeler()])
    const peers = collectSessionPeers({ workspaces, self, muted, hostLabel, now })
    if (json) {
      printResult(
        { ...settingsReply, result: { enabled: settings.sessionPeersEnabled === true, peers } },
        true,
        () => ''
      )
      return
    }
    const session = getOptionalStringFlag(flags, 'session')
    if (!hook || !session || !/^[\w-]{1,128}$/.test(session)) {
      const { lines, omitted } = capSessionPeerLines(peers, now)
      if (hook && lines.length === 0) {
        return
      }
      writeStdoutLine(
        lines.length === 0
          ? 'No other live agent sessions.'
          : [SESSION_PEERS_HEADER, ...lines, ...(omitted ? [`(+${omitted} more)`] : [])].join('\n')
      )
      return
    }
    const delta = await changedSince(session, peers)
    const { lines, omitted } = capSessionPeerLines(delta.changed, now)
    if (lines.length === 0 && delta.ended === 0) {
      return
    }
    const tail = [
      delta.unchanged
        ? `${delta.unchanged} other session(s) unchanged since your last brief`
        : null,
      delta.ended ? `${delta.ended} session(s) ended since your last brief` : null,
      omitted ? `+${omitted} more (run \`orca peers\`)` : null
    ].filter(Boolean)
    writeStdoutLine(
      [
        `<orca-peer-sessions>`,
        delta.first ? SESSION_PEERS_HEADER : 'Orca peer sessions, changes since your last brief:',
        ...lines,
        ...(tail.length ? [`(${tail.join('; ')})`] : []),
        `</orca-peer-sessions>`
      ].join('\n')
    )
  }
}
