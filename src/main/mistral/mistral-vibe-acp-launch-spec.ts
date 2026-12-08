import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { directoryAccountBinding, type AcpAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverMistralVibeInstructions } from '../acp/launch/acp-instructions'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import type { AgentSessionModelOption } from '../../shared/agent-session/options/model-catalog/agent-session-model-option'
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

const DEFAULT_VIBE_EFFORTS = [
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Max' }
]

const SEED_VIBE_MODELS: readonly { id: string; label: string }[] = [
  { id: 'mistral-large-4-0', label: 'Mistral Large 4' },
  { id: 'zai-glm-5-3', label: 'GLM 5.3 (Mistral Hosted)' },
  { id: 'zai-glm-5-3-flash', label: 'GLM 5.3 Flash (Mistral Hosted)' },
  { id: 'deepseek-v4-1-flash-1017', label: 'DeepSeek V4.1 Flash (Mistral Hosted)' },
  { id: 'mistral-medium-latest', label: 'Mistral Medium 3.5' }
]

export async function readMistralVibeModelCatalog(
  vibeHome = process.env.VIBE_HOME?.trim() || join(homedir(), '.vibe')
): Promise<AgentSessionModelOption[]> {
  let activeModel: string | null = null
  try {
    const rawConfig = await readFile(join(vibeHome, 'config.toml'), 'utf8')
    const match = /^\s*active_model\s*=\s*"([^"]+)"/m.exec(rawConfig)
    if (match?.[1]?.trim()) {
      activeModel = match[1].trim()
    }
  } catch {
    // Default config when config.toml does not exist yet.
  }

  const seen = new Set<string>()
  const catalog: AgentSessionModelOption[] = []

  const pushEntry = (
    id: string,
    label: string,
    efforts = DEFAULT_VIBE_EFFORTS,
    description?: string
  ): void => {
    if (!id || seen.has(id)) {
      return
    }
    seen.add(id)
    const defaultEffort = efforts.some((e) => e.value === 'high') ? 'high' : efforts[0]?.value
    catalog.push({
      id,
      label,
      ...(description ? { description } : {}),
      isDefault: activeModel ? id === activeModel : catalog.length === 0,
      efforts,
      ...(defaultEffort ? { defaultEffort } : {}),
      declaredDefaultEffort: defaultEffort ?? null
    })
  }

  try {
    const rawCache = await readFile(join(vibeHome, 'model_catalog_cache.json'), 'utf8')
    const parsed: unknown = JSON.parse(rawCache)
    if (typeof parsed === 'object' && parsed !== null) {
      for (const bucket of Object.values(parsed)) {
        if (typeof bucket !== 'object' || bucket === null || !('payload' in bucket)) {
          continue
        }
        const payload = bucket.payload
        if (typeof payload !== 'object' || payload === null || !('models' in payload)) {
          continue
        }
        if (!Array.isArray(payload.models)) {
          continue
        }
        for (const item of payload.models) {
          if (typeof item !== 'object' || item === null || !('id' in item)) {
            continue
          }
          const id = typeof item.id === 'string' ? item.id.trim() : ''
          if (!id) {
            continue
          }
          const label =
            'label' in item && typeof item.label === 'string' && item.label.trim()
              ? item.label.trim()
              : id
          const description =
            'description' in item && typeof item.description === 'string' && item.description.trim()
              ? item.description.trim()
              : undefined
          let efforts = DEFAULT_VIBE_EFFORTS
          if (
            'parameters' in item &&
            typeof item.parameters === 'object' &&
            item.parameters !== null &&
            'reasoning' in item.parameters &&
            Array.isArray(item.parameters.reasoning)
          ) {
            const mapped = item.parameters.reasoning
              .filter((val): val is string => typeof val === 'string' && val !== 'none')
              .map((val) => ({
                value: val,
                label: `${val.charAt(0).toUpperCase()}${val.slice(1)}`
              }))
            if (mapped.length > 0) {
              efforts = mapped
            }
          }
          pushEntry(id, label, efforts, description)
        }
      }
    }
  } catch {
    // Fall back to built-in Mistral Vibe seed catalog below.
  }

  if (activeModel && !seen.has(activeModel)) {
    const seedMatch = SEED_VIBE_MODELS.find((m) => m.id === activeModel)
    pushEntry(activeModel, seedMatch?.label ?? activeModel)
  }
  for (const seed of SEED_VIBE_MODELS) {
    pushEntry(seed.id, seed.label)
  }

  return catalog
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
    kind: 'initialize',
    read: () => readMistralVibeModelCatalog(),
    listingNamesConfiguredModel: true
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
