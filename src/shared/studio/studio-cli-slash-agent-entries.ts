import type { StudioCliSlashEntry } from './studio-cli-slash-catalog'

// Fork: per-agent official CLI slash-command tables referenced by studio-cli-slash-catalog.ts.

export const UNIVERSAL_STUDIO_COMMANDS: readonly StudioCliSlashEntry[] = [
  {
    name: 'usage',
    aliases: ['quota', 'limits'],
    description: 'View live CLI model & account quota usage',
    actionKind: 'usage'
  },
  {
    name: 'status',
    aliases: ['stats', 'cost'],
    description: 'View CLI account status, active quotas, and session usage',
    actionKind: 'usage'
  },
  {
    name: 'model',
    argumentHint: '[model]',
    description: 'Choose or switch the active CLI model',
    actionKind: 'host-native'
  },
  {
    name: 'effort',
    argumentHint: '[level]',
    description: 'Choose reasoning effort level',
    actionKind: 'host-native'
  },
  {
    name: 'compact',
    description: 'Summarize and compact conversation context',
    actionKind: 'host-native'
  },
  { name: 'clear', description: 'Clear conversation context', actionKind: 'host-native' },
  {
    name: 'new',
    description: 'Start a new conversation',
    actionKind: 'studio-ui',
    studioTarget: 'new-conversation'
  },
  {
    name: 'resume',
    aliases: ['sessions'],
    argumentHint: '[search]',
    description: 'Browse and resume saved CLI conversations',
    actionKind: 'host-native'
  },
  {
    name: 'diff',
    description: 'Open Workspace Review & Git Diff drawer',
    actionKind: 'studio-ui',
    studioTarget: 'review'
  },
  {
    name: 'files',
    description: 'Open Workspace Files drawer',
    actionKind: 'studio-ui',
    studioTarget: 'files'
  },
  {
    name: 'terminal',
    description: 'Toggle live Workspace Terminal',
    actionKind: 'studio-ui',
    studioTarget: 'terminal'
  },
  {
    name: 'plugins',
    description: 'Open Plugins & Skills manager',
    actionKind: 'studio-ui',
    studioTarget: 'plugins'
  },
  { name: 'mcp', description: 'Inspect or manage MCP servers', actionKind: 'host-native' },
  {
    name: 'config',
    aliases: ['settings'],
    description: 'Open Studio & CLI Settings',
    actionKind: 'studio-ui',
    studioTarget: 'settings'
  },
  {
    name: 'doctor',
    aliases: ['version'],
    description: 'Run official CLI version and health check',
    actionKind: 'cli-exec'
  },
  {
    name: 'help',
    description: 'Show available official CLI commands and options',
    actionKind: 'cli-exec'
  }
]

const ANTIGRAVITY_EXTRA_COMMANDS: readonly StudioCliSlashEntry[] = [
  {
    name: 'credits',
    description: 'Show remaining Google AI credits via official agy CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'goal',
    argumentHint: '<objective>',
    description: 'Run autonomously until the specified goal is completely achieved',
    actionKind: 'agent-prompt'
  },
  {
    name: 'plan',
    argumentHint: '[task]',
    description: 'Plan step-by-step before executing a complex task',
    actionKind: 'agent-prompt'
  },
  {
    name: 'boost',
    argumentHint: '<task>',
    description: 'Invoke Boost multi-agent orchestrator with verification',
    actionKind: 'agent-prompt'
  },
  {
    name: 'teamwork',
    argumentHint: '<project>',
    description: 'Invoke a team of autonomous agents on a large task',
    actionKind: 'agent-prompt'
  },
  {
    name: 'grill-me',
    argumentHint: '[topic]',
    description: 'Interactive interview to align on design decisions',
    actionKind: 'agent-prompt'
  },
  {
    name: 'learn',
    argumentHint: '[lesson]',
    description: 'Reflect on corrections to persist reusable skills or rules',
    actionKind: 'agent-prompt'
  },
  {
    name: 'schedule',
    argumentHint: '<instruction>',
    description: 'Run an instruction on a recurring schedule or timer',
    actionKind: 'agent-prompt'
  },
  {
    name: 'browser',
    argumentHint: '<task>',
    description: 'Invoke the browser agent for live web workflows',
    actionKind: 'agent-prompt'
  },
  {
    name: 'swarm',
    argumentHint: '[brief]',
    description: 'Coordinate multi-agent swarm workers',
    actionKind: 'agent-prompt'
  },
  {
    name: 'agents',
    description: 'List available custom agents via official agy CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'skills',
    description: 'List installed skills via official agy CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'plugin',
    argumentHint: '[list|...]',
    description: 'Inspect or manage plugins via official agy CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'hooks',
    description: 'Inspect configured tool-event hooks via official agy CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'permissions',
    description: 'Inspect tool permission rules via official agy CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'changelog',
    description: 'Show official Antigravity CLI release notes',
    actionKind: 'cli-exec'
  }
]

const CLAUDE_EXTRA_COMMANDS: readonly StudioCliSlashEntry[] = [
  {
    name: 'review',
    argumentHint: '[scope]',
    description: 'Review current branch or uncommitted changes',
    actionKind: 'agent-prompt'
  },
  {
    name: 'init',
    description: 'Initialize or refresh project CLAUDE.md instructions',
    actionKind: 'agent-prompt'
  },
  {
    name: 'plan',
    argumentHint: '[task]',
    description: 'Plan carefully before editing files',
    actionKind: 'agent-prompt'
  },
  {
    name: 'memory',
    argumentHint: '[note]',
    description: 'Inspect or update Claude memory files',
    actionKind: 'agent-prompt'
  },
  {
    name: 'plugin',
    description: 'List installed Claude Code plugins via official CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'agents',
    description: 'List configured Claude subagents via official CLI',
    actionKind: 'cli-exec'
  },
  {
    name: 'fork',
    description: 'Fork this conversation from its latest response',
    actionKind: 'host-native'
  },
  {
    name: 'btw',
    argumentHint: '<question>',
    description: 'Ask a quick side-chat question without polluting context',
    actionKind: 'host-native'
  }
]

export const CODEX_KIRO_EXTRA_COMMANDS: readonly StudioCliSlashEntry[] = [
  {
    name: 'review',
    argumentHint: '[scope]',
    description: 'Review current repository changes',
    actionKind: 'agent-prompt'
  },
  {
    name: 'init',
    description: 'Create or update AGENTS.md project instructions',
    actionKind: 'agent-prompt'
  },
  {
    name: 'plan',
    argumentHint: '[task]',
    description: 'Switch to Plan mode or draft an implementation plan',
    actionKind: 'agent-prompt'
  },
  {
    name: 'goal',
    argumentHint: '<objective>',
    description: 'Set an autonomous session goal',
    actionKind: 'agent-prompt'
  }
]

const AIDER_EXTRA_COMMANDS: readonly StudioCliSlashEntry[] = [
  { name: 'tokens', description: 'Report current context token usage', actionKind: 'agent-prompt' },
  {
    name: 'add',
    argumentHint: '<files>',
    description: 'Add files to Aider chat',
    actionKind: 'agent-prompt'
  },
  {
    name: 'drop',
    argumentHint: '[files]',
    description: 'Remove files from Aider chat',
    actionKind: 'agent-prompt'
  },
  {
    name: 'architect',
    argumentHint: '<prompt>',
    description: 'Enter Architect mode',
    actionKind: 'agent-prompt'
  },
  {
    name: 'ask',
    argumentHint: '<question>',
    description: 'Ask about code without editing',
    actionKind: 'agent-prompt'
  },
  { name: 'undo', description: 'Undo last Aider Git commit', actionKind: 'agent-prompt' }
]

export const EXTRA_SLASH_COMMANDS_BY_AGENT: Readonly<
  Record<string, readonly StudioCliSlashEntry[]>
> = {
  antigravity: ANTIGRAVITY_EXTRA_COMMANDS,
  claude: CLAUDE_EXTRA_COMMANDS,
  openclaude: CLAUDE_EXTRA_COMMANDS,
  codex: CODEX_KIRO_EXTRA_COMMANDS,
  kiro: CODEX_KIRO_EXTRA_COMMANDS,
  opencode: CODEX_KIRO_EXTRA_COMMANDS,
  opencode2: CODEX_KIRO_EXTRA_COMMANDS,
  copilot: CODEX_KIRO_EXTRA_COMMANDS,
  cursor: CODEX_KIRO_EXTRA_COMMANDS,
  hermes: CODEX_KIRO_EXTRA_COMMANDS,
  'mistral-vibe': CODEX_KIRO_EXTRA_COMMANDS,
  aider: AIDER_EXTRA_COMMANDS
}
