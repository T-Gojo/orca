import type { AgentType } from '../agent-status/contracts/agent-status-types'
import type { SlashCommandSuggestion } from '../native-chat/input/commands/native-chat-slash-commands'
import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'
import {
  CODEX_KIRO_EXTRA_COMMANDS,
  EXTRA_SLASH_COMMANDS_BY_AGENT,
  UNIVERSAL_STUDIO_COMMANDS
} from './studio-cli-slash-agent-entries'

// Fork: universal CLI slash-command catalog & classification across all 44 official Orca CLIs.

export type StudioCliSlashActionKind =
  | 'usage'
  | 'cli-exec'
  | 'studio-ui'
  | 'agent-prompt'
  | 'host-native'

export type StudioUiSlashTarget =
  | 'review'
  | 'files'
  | 'terminal'
  | 'plugins'
  | 'settings'
  | 'automations'
  | 'companion'
  | 'new-conversation'
  | 'handover'

export type StudioCliSlashEntry = {
  name: string
  description: string
  argumentHint?: string
  aliases?: readonly string[]
  actionKind: StudioCliSlashActionKind
  studioTarget?: StudioUiSlashTarget
}

export type StudioCliSlashCommandRequest = {
  agent: string
  command: string
  args?: string
  cwd?: string
}

export type StudioCliSlashCommandResult = {
  ok: boolean
  invocation: string
  stdout: string
  stderr: string
  durationMs: number
}

const HANDOVER_STUDIO_COMMAND: StudioCliSlashEntry = {
  name: 'handover',
  aliases: ['handoff', 'switch'],
  argumentHint: '[cli]',
  description: 'Hand over & continue this session in another official CLI',
  actionKind: 'studio-ui',
  studioTarget: 'handover'
}

export function getStudioCliSlashCommands(agent: string): readonly StudioCliSlashEntry[] {
  const extras = EXTRA_SLASH_COMMANDS_BY_AGENT[agent] ?? CODEX_KIRO_EXTRA_COMMANDS
  const seen = new Set<string>()
  const out: StudioCliSlashEntry[] = []
  for (const item of [
    ...UNIVERSAL_STUDIO_COMMANDS.slice(0, 2),
    HANDOVER_STUDIO_COMMAND,
    ...extras,
    ...UNIVERSAL_STUDIO_COMMANDS.slice(2)
  ]) {
    if (!seen.has(item.name)) {
      seen.add(item.name)
      out.push(item)
    }
  }
  return out
}

export function isStudioInterceptedSlashAction(kind: StudioCliSlashActionKind): boolean {
  return kind === 'usage' || kind === 'cli-exec' || kind === 'studio-ui'
}

export function mergeStudioCliSlashSuggestions(
  agent: AgentType,
  base: readonly SlashCommandSuggestion[]
): SlashCommandSuggestion[] {
  const catalog = getStudioCliSlashCommands(agent)
  const existing = new Map(base.map((row) => [row.name.toLowerCase(), row]))
  const head: SlashCommandSuggestion[] = []
  const tail: SlashCommandSuggestion[] = []
  const updatedBase: SlashCommandSuggestion[] = [...base]

  for (const entry of catalog) {
    const key = entry.name.toLowerCase()
    const intercepted = isStudioInterceptedSlashAction(entry.actionKind)
    const found = existing.get(key)
    if (!found) {
      const suggestion: SlashCommandSuggestion = {
        name: entry.name,
        description: entry.description,
        ...(entry.argumentHint ? { argumentHint: entry.argumentHint } : {}),
        ...(entry.aliases ? { aliases: entry.aliases } : {}),
        ...(intercepted ? { orcaOwned: true as const } : {})
      }
      if (entry.name === 'usage') {
        head.push(suggestion)
      } else {
        tail.push(suggestion)
      }
    } else if (intercepted && !found.orcaOwned) {
      const idx = updatedBase.findIndex((item) => item.name.toLowerCase() === key)
      if (idx !== -1) {
        updatedBase[idx] = {
          ...found,
          description: found.description ?? entry.description,
          ...(entry.aliases && !found.aliases ? { aliases: entry.aliases } : {}),
          orcaOwned: true
        }
      }
    }
  }
  return [...head, ...updatedBase, ...tail]
}

export function parseLeadingSlashCommand(draft: string): { name: string; args: string } | null {
  const trimmed = draft.trim()
  if (!trimmed.startsWith('/')) {
    return null
  }
  const match = /^\/([a-zA-Z0-9:_-]+)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match || !match[1]) {
    return null
  }
  return {
    name: match[1].toLowerCase(),
    args: (match[2] ?? '').trim()
  }
}

export function resolveStudioSlashEntry(
  agent: string,
  commandName: string
): StudioCliSlashEntry | null {
  const target = commandName.toLowerCase()
  for (const entry of getStudioCliSlashCommands(agent)) {
    if (
      entry.name.toLowerCase() === target ||
      entry.aliases?.some((alias) => alias.toLowerCase() === target)
    ) {
      return entry
    }
  }
  return null
}

export function mapAgentToRateLimitProvider(agent: string): ProviderRateLimits['provider'] | null {
  switch (agent) {
    case 'antigravity':
      return 'antigravity'
    case 'claude':
    case 'openclaude':
      return 'claude'
    case 'codex':
      return 'codex'
    case 'kiro':
      return 'kiro'
    case 'mistral-vibe':
      return 'mistral'
    case 'opencode':
    case 'opencode2':
      return 'opencode-go'
    case 'cursor':
      return 'cursor'
    case 'grok':
      return 'grok'
    case 'kimi':
      return 'kimi'
    case 'zcode':
      return 'zcode'
    default:
      return null
  }
}
