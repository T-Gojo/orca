// Fork: shared types and instant first-frame model seeds across all official CLIs before prompt 1.

export type StudioCliEffortChoice = {
  value: string
  label: string
}

export type StudioDiscoveredCliModel = {
  id: string
  label: string
  isDefault?: boolean
  defaultEffort?: string
  efforts?: readonly StudioCliEffortChoice[]
}

export type StudioCliModelDiscoveryResult = {
  agent: string
  models: StudioDiscoveredCliModel[]
  defaultModelId: string | null
  defaultEffort: string | null
}

const STANDARD_EFFORTS: readonly StudioCliEffortChoice[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' }
]

const EXTENDED_EFFORTS: readonly StudioCliEffortChoice[] = [
  ...STANDARD_EFFORTS,
  { value: 'xhigh', label: 'XHigh' }
]

const CLAUDE_EFFORTS: readonly StudioCliEffortChoice[] = [
  ...STANDARD_EFFORTS,
  { value: 'max', label: 'Max' }
]

export const STUDIO_SEED_MODELS_BY_AGENT: Readonly<
  Record<string, readonly StudioDiscoveredCliModel[]>
> = {
  antigravity: [
    {
      id: 'gemini-4-neon',
      label: 'Gemini 4 Neon',
      isDefault: true,
      defaultEffort: 'high',
      efforts: EXTENDED_EFFORTS
    },
    {
      id: 'gemini-4-carbon',
      label: 'Gemini 4 Carbon',
      defaultEffort: 'high',
      efforts: STANDARD_EFFORTS
    },
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen',
      defaultEffort: 'high',
      efforts: EXTENDED_EFFORTS
    },
    {
      id: 'claude-opus-5-5',
      label: 'Claude Opus 5.5',
      defaultEffort: 'high',
      efforts: STANDARD_EFFORTS
    },
    {
      id: 'claude-sonnet-5-5',
      label: 'Claude Sonnet 5.5',
      defaultEffort: 'high',
      efforts: STANDARD_EFFORTS
    }
  ],
  claude: [
    {
      id: 'sonnet',
      label: 'Claude Sonnet 4.6',
      isDefault: true,
      defaultEffort: 'high',
      efforts: CLAUDE_EFFORTS
    },
    { id: 'opus', label: 'Claude Opus 4.7', defaultEffort: 'high', efforts: CLAUDE_EFFORTS },
    { id: 'haiku', label: 'Claude Haiku 4.5' }
  ],
  openclaude: [
    { id: 'sonnet', label: 'Claude Sonnet 4.6', isDefault: true },
    { id: 'opus', label: 'Claude Opus 4.7' },
    { id: 'haiku', label: 'Claude Haiku 4.5' }
  ],
  codex: [
    {
      id: 'gpt-5.6-sol',
      label: 'GPT-5.6 Sol',
      isDefault: true,
      defaultEffort: 'high',
      efforts: EXTENDED_EFFORTS
    },
    {
      id: 'gpt-5.5',
      label: 'GPT-5.5',
      defaultEffort: 'high',
      efforts: EXTENDED_EFFORTS
    },
    {
      id: 'gpt-5.2-codex',
      label: 'GPT-5.2 Codex',
      defaultEffort: 'high',
      efforts: EXTENDED_EFFORTS
    }
  ],
  kiro: [
    { id: 'claude-sonnet-4.5', label: 'Claude Sonnet 4.5', isDefault: true },
    { id: 'claude-opus-4.5', label: 'Claude Opus 4.5' },
    { id: 'claude-sonnet-4', label: 'Claude Sonnet 4' },
    { id: 'claude-haiku-4.5', label: 'Claude Haiku 4.5' }
  ],
  'mistral-vibe': [
    {
      id: 'devstral-medium-latest',
      label: 'Devstral Medium',
      isDefault: true,
      efforts: STANDARD_EFFORTS
    },
    { id: 'devstral-small-latest', label: 'Devstral Small', efforts: STANDARD_EFFORTS },
    { id: 'mistral-large-latest', label: 'Mistral Large', efforts: STANDARD_EFFORTS },
    { id: 'mistral-medium-latest', label: 'Mistral Medium', efforts: STANDARD_EFFORTS },
    { id: 'codestral-latest', label: 'Codestral' }
  ],
  cursor: [
    { id: 'auto', label: 'Auto', isDefault: true },
    { id: 'claude-opus-4-8', label: 'Claude Opus 4.8', efforts: STANDARD_EFFORTS },
    { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', efforts: STANDARD_EFFORTS }
  ],
  copilot: [
    { id: 'claude-sonnet-4.6', label: 'Claude Sonnet 4.6', isDefault: true },
    { id: 'claude-opus-4.7', label: 'Claude Opus 4.7' },
    { id: 'gpt-5.5', label: 'GPT-5.5' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { id: 'auto', label: 'Auto' }
  ],
  grok: [
    { id: 'grok-4.7', label: 'Grok 4.7', isDefault: true, efforts: STANDARD_EFFORTS },
    { id: 'grok-4.6', label: 'Grok 4.6', efforts: STANDARD_EFFORTS },
    { id: 'grok-4.5', label: 'Grok 4.5', efforts: STANDARD_EFFORTS }
  ]
}

export function getStudioSeedModels(agent: string): readonly StudioDiscoveredCliModel[] {
  return STUDIO_SEED_MODELS_BY_AGENT[agent] ?? []
}
