import type { CommandHandler } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import { writeStdoutLine } from '../output/stdout-line'
import { formatAgentRead } from '../agents/agent-conversations'
import { terminalSendHandler } from '../terminals/terminal-send'
import { parseExecutionHostId } from '../../shared/execution-host/execution-host'
import {
  AGENT_READ_MAX_LIMIT,
  type AgentReadResult
} from '../../shared/agent-conversations/agent-conversation-contracts'
import type {
  RuntimeWorktreeAgentRow,
  RuntimeWorktreePsResult
} from '../../shared/worktree/catalog/runtime-worktree-contracts'
import {
  collectSessionPeers,
  formatSessionPeerLine,
  type SessionPeer
} from '../../shared/session-peers/session-peers-brief'
import {
  sessionPeersMutedHandles,
  type SessionPeersSettingsFields
} from '../../shared/session-peers/session-peers-settings'
import { hostLabeler, readWorkspaces, selfFromEnv } from './session-peers-handlers'

// Fork (FORK.md §23): read one linked peer in more depth, or pass it a message, when the user asks.

const PEER_HOST_TIMEOUT_MS = 15_000
const DEFAULT_MAX_CHARS = 8_000
const MAX_CHARS_LIMIT = 60_000

type Located = {
  peer: SessionPeer
  row: RuntimeWorktreeAgentRow
  client: RuntimeClient
  settings: SessionPeersSettingsFields
  workspaces: RuntimeWorktreePsResult['worktrees']
  hostLabel: (hostId: string | undefined) => string
}

/** The live, linked peer `ref` names, and a client for the machine it runs on. */
async function locatePeer(client: RuntimeClient, ref: string): Promise<Located> {
  const settings = (await client.call<{ settings: SessionPeersSettingsFields }>('settings.get'))
    .result.settings
  const [workspaces, hostLabel] = await Promise.all([readWorkspaces(client, false), hostLabeler()])
  const peers = collectSessionPeers({
    workspaces,
    self: selfFromEnv(),
    muted: new Set(sessionPeersMutedHandles(settings)),
    hostLabel,
    now: Date.now()
  })
  const wanted = ref.replace(/^orca_session_id:/, '')
  const peer = peers.find((entry) => entry.ref === ref || entry.orcaSessionId === wanted)
  const row = peer
    ? workspaces
        .flatMap((workspace) => workspace.agents ?? [])
        .find((agent) => `${peer.hostId}:${agent.paneKey}` === peer.key)
    : undefined
  if (!peer || !row) {
    throw new RuntimeClientError(
      'not_found',
      `No live linked session with ref ${ref}. Run \`orca peers\` for the current refs; a session kept apart in the Resources panel can't be read or messaged.`
    )
  }
  const host = parseExecutionHostId(peer.hostId)
  const peerClient =
    host?.kind === 'runtime'
      ? new RuntimeClient(undefined, PEER_HOST_TIMEOUT_MS, null, host.environmentId)
      : client
  return { peer, row, client: peerClient, settings, workspaces, hostLabel }
}

function keepNewest(text: string, maxChars: number): string {
  return text.length <= maxChars
    ? text
    : `…(older part cut; pass --max-chars to read more)\n${text.slice(text.length - maxChars)}`
}

function selfDescription(located: Located): string {
  const self = selfFromEnv()
  for (const workspace of located.workspaces) {
    const agent = (workspace.agents ?? []).find(
      (entry) =>
        (self.paneKey !== undefined && entry.paneKey === self.paneKey) ||
        (self.handle !== undefined && entry.address === self.handle)
    )
    if (agent) {
      const where = [workspace.repo, workspace.displayName].filter(Boolean).join('/')
      return `the ${agent.agentType ?? 'agent'} session in ${where} on ${located.hostLabel(workspace.hostId)}${self.handle ? ` (ref: ${self.handle})` : ''}`
    }
  }
  return self.handle ? `the session with ref ${self.handle}` : 'another Orca session'
}

export const SESSION_PEERS_RELAY_HANDLERS: Record<string, CommandHandler> = {
  'peers show': async ({ client, flags }) => {
    const messages = getOptionalPositiveIntegerFlag(flags, 'messages')
    if (messages !== undefined && messages > AGENT_READ_MAX_LIMIT) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--messages can be at most ${AGENT_READ_MAX_LIMIT}.`
      )
    }
    const maxChars = Math.min(
      getOptionalPositiveIntegerFlag(flags, 'max-chars') ?? DEFAULT_MAX_CHARS,
      MAX_CHARS_LIMIT
    )
    const located = await locatePeer(client, getRequiredStringFlag(flags, 'ref'))
    const { peer, row } = located
    const parts = [
      formatSessionPeerLine(peer, Date.now()),
      `Its latest prompt:\n${row.taskTitle ? `[${row.taskTitle}] ` : ''}${row.prompt || '(none)'}`,
      row.state === 'working' && row.toolName
        ? `Running now: ${[row.toolName, row.toolInput].filter(Boolean).join(' ')}`
        : null,
      `Its last reply:\n${row.lastAssistantMessage || '(none yet)'}`
    ]
    if (messages) {
      if (!row.orcaSessionId) {
        parts.push('(Its conversation history is not readable from Orca.)')
      } else {
        const history = await located.client
          .call<AgentReadResult>('agent.read', {
            id: `orca_session_id:${row.orcaSessionId}`,
            limit: messages
          })
          .then((reply) => formatAgentRead(reply.result))
          .catch((error: unknown) => `(Could not read its history: ${String(error)})`)
        parts.push(`Its last ${messages} conversation entries:\n${history}`)
      }
    }
    writeStdoutLine(
      `<orca-peer-session>\n${keepNewest(parts.filter(Boolean).join('\n\n'), maxChars)}\n</orca-peer-session>`
    )
  },
  'peers send': async (ctx) => {
    const ref = getRequiredStringFlag(ctx.flags, 'ref')
    const text = getRequiredStringFlag(ctx.flags, 'text')
    const located = await locatePeer(ctx.client, ref)
    if (located.settings.sessionPeersEnabled !== true) {
      throw new RuntimeClientError(
        'not_linked',
        'Connect sessions is off on this machine, so sessions are not linked. Turn it on in the Resources panel, or ask the user to.'
      )
    }
    if (!located.row.address?.startsWith('term_')) {
      throw new RuntimeClientError(
        'unsupported',
        'That session is a chat, which cannot take relayed messages yet. Only terminal agent sessions can.'
      )
    }
    const wrapped = [
      `[Message passed on by Orca Connect sessions from ${selfDescription(located)}, at the user's request:]`,
      text,
      '[It comes from the user through that session. Reply in your own session; that session can follow your status with `orca peers`.]'
    ].join('\n')
    const waitSubmit = getOptionalStringFlag(ctx.flags, 'wait-submit') ?? '10'
    await terminalSendHandler({
      ...ctx,
      client: located.client,
      flags: new Map<string, string | boolean>([
        ['terminal', located.row.address],
        ['text', wrapped],
        ['enter', true],
        ['wait-submit', waitSubmit]
      ])
    })
  }
}
