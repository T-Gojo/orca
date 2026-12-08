import { readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { directoryAccountBinding, type AcpAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverMistralVibeInstructions } from '../acp/launch/acp-instructions'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { MISTRAL_VIBE_ACP_DIALECT } from './mistral-vibe-acp-dialect'
import { ensureVibeTrustedWorkspaceFolder } from './vibe-trusted-folders'

// Fork: Mistral Vibe (`vibe-acp`) first-class structured ACP launch spec (FORK.md §10 / §26).

const MISTRAL_VIBE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue', '--resume'],
      markers: ['--resume']
    })
}

const vibeDirectory = directoryAccountBinding('VIBE_HOME', (homePath) => join(homePath, '.vibe'))

// Leave VIBE_HOME unset when it resolves to the user's default ~/.vibe folder so Vibe's own
// keyring, OAuth credentials, MCP config, and session journals stay in their canonical home.
const MISTRAL_VIBE_ACCOUNT: AcpAccountBinding = {
  ...vibeDirectory,
  environment: (home, env) => {
    const pinned = vibeDirectory.environment(home, env)
    const defaultFolder = join(homedir(), '.vibe')
    return env.VIBE_HOME === undefined && pinned.VIBE_HOME === defaultFolder ? env : pinned
  }
}

async function discardVibeListingSession(input: {
  sessionId: string
  accountHomePath: string
}): Promise<void> {
  const logsDir = join(input.accountHomePath, 'logs', 'session')
  const shortPrefix = input.sessionId.slice(0, 8)
  const entries = await readdir(logsDir).catch(() => [])
  for (const name of entries) {
    if (name === input.sessionId || (shortPrefix.length >= 8 && name.endsWith(`_${shortPrefix}`))) {
      await rm(join(logsDir, name), { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export const MISTRAL_VIBE_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'mistral-vibe',
  command: 'vibe-acp',
  // The terminal agent's Command setting runs `vibe` (interactive TUI), whereas `vibe-acp` serves ACP.
  ignoreAgentCommandSetting: true,
  args: () => [],
  env: {},
  dialect: MISTRAL_VIBE_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('mistral-vibe')?.loginCommand ?? ['vibe', '--setup'],
  account: MISTRAL_VIBE_ACCOUNT,
  installDirectories: ({ env, homePath }) => [
    join(homePath, '.local', 'bin'),
    ...(env.APPDATA ? [join(env.APPDATA, 'Python', 'Scripts')] : []),
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, 'Programs', 'MistralVibe', 'bin')] : [])
  ],
  minimumVersions: ['3.1.0'],
  permissionModeConfig: {
    values: {
      ask: 'ask',
      'accept-edits': 'accept-edits',
      auto: 'smart-approve',
      'full-access': 'auto-approve'
    }
  },
  modelDiscovery: {
    kind: 'session',
    inPrivateFolder: true,
    listingNamesConfiguredModel: true,
    discardSession: discardVibeListingSession
  },
  resolveSessionMeta: async ({ cwd, env }) => {
    await ensureVibeTrustedWorkspaceFolder({
      cwd,
      vibeHome: env.VIBE_HOME,
      createVibeHomeIfMissing: true
    }).catch(() => undefined)
    return undefined
  },
  instructions: deliverMistralVibeInstructions,
  instructionsInWorkspace: true,
  compaction: true,
  compactionInstructions: true,
  transcriptImport: null,
  sessionHistory: MISTRAL_VIBE_SESSION_HISTORY
}
