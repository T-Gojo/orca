import { agentChoiceCliApply } from '../../../agent-launch/choices/agent-choice-cli-apply'
import type { AgentSessionOptionCatalog, CatalogOption } from './agent-session-option-catalog-types'

// Fork: Mistral Vibe (`vibe-acp` / `vibe`) seed option catalog for structured chat & terminal launches.

const MISTRAL_VIBE_EFFORT: CatalogOption = {
  id: 'effort',
  label: 'Thinking',
  category: 'thought_level',
  kind: {
    type: 'select',
    choices: [
      { value: 'low', label: 'Low' },
      { value: 'high', label: 'High' },
      { value: 'max', label: 'Max' }
    ],
    defaultValue: 'high'
  },
  apply: {
    ...agentChoiceCliApply(
      'mistral-vibe',
      [
        {
          kind: 'value',
          names: ['--thinking'],
          lift: 'separate-and-long-equals'
        }
      ],
      '--thinking'
    )
  }
}

export const MISTRAL_VIBE_SESSION_OPTION_CATALOG: AgentSessionOptionCatalog = {
  supportsWorkerLaunchPreferences: true,
  models: [
    { id: 'mistral-large-4-0', label: 'Mistral Large 4', isDefault: true },
    { id: 'zai-glm-5-3', label: 'GLM 5.3 (Mistral Hosted)' },
    { id: 'zai-glm-5-3-flash', label: 'GLM 5.3 Flash (Mistral Hosted)' },
    { id: 'deepseek-v4-1-flash-1017', label: 'DeepSeek V4.1 Flash (Mistral Hosted)' },
    { id: 'mistral-medium-latest', label: 'Mistral Medium 3.5' }
  ].map((model) => ({ ...model, options: [MISTRAL_VIBE_EFFORT] })),
  modelApply: {
    ...agentChoiceCliApply(
      'mistral-vibe',
      [
        {
          kind: 'value',
          names: ['--model'],
          lift: 'separate-and-long-equals'
        }
      ],
      '--model'
    )
  },
  unknownModelOptions: [MISTRAL_VIBE_EFFORT]
}
