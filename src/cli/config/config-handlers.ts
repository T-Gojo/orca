import type { CommandHandler } from '../dispatch/dispatch'
import { getRequiredStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX,
  ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN,
  isAntigravityDelegationMode,
  resolveAntigravityHeadlessConfig
} from '../../shared/agent-accounts/antigravity/antigravity-delegation-mode'

type ConfigKeySpec = {
  canonical: string
  aliases: readonly string[]
  settingKey:
    | 'antigravityDelegationMode'
    | 'antigravityHeadlessAccount'
    | 'antigravityHeadlessMaxParallel'
  parse: (raw: string) => string | number
}

const CONFIG_KEYS: readonly ConfigKeySpec[] = [
  {
    canonical: 'antigravity.delegationMode',
    aliases: ['antigravityDelegationMode'],
    settingKey: 'antigravityDelegationMode',
    parse: (raw) => {
      if (!isAntigravityDelegationMode(raw)) {
        throw new RuntimeClientError(
          'invalid_argument',
          `Invalid value "${raw}" for antigravity.delegationMode. Use "headless" or "orca".`
        )
      }
      return raw
    }
  },
  {
    canonical: 'antigravity.headlessAccount',
    aliases: ['antigravityHeadlessAccount'],
    settingKey: 'antigravityHeadlessAccount',
    parse: (raw) => {
      const trimmed = raw.trim()
      if (!trimmed || trimmed.length > 256) {
        throw new RuntimeClientError(
          'invalid_argument',
          'antigravity.headlessAccount must be "system" or a non-empty account id/email.'
        )
      }
      return trimmed
    }
  },
  {
    canonical: 'antigravity.headlessMaxParallel',
    aliases: ['antigravityHeadlessMaxParallel'],
    settingKey: 'antigravityHeadlessMaxParallel',
    parse: (raw) => {
      if (!/^\d+$/.test(raw.trim())) {
        throw new RuntimeClientError(
          'invalid_argument',
          `antigravity.headlessMaxParallel must be an integer between ${ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN} and ${ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX}.`
        )
      }
      const value = Number.parseInt(raw.trim(), 10)
      if (
        value < ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN ||
        value > ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX
      ) {
        throw new RuntimeClientError(
          'invalid_argument',
          `antigravity.headlessMaxParallel must be between ${ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MIN} and ${ANTIGRAVITY_HEADLESS_MAX_PARALLEL_MAX}.`
        )
      }
      return value
    }
  }
]

function resolveConfigKey(rawKey: string): ConfigKeySpec {
  const key = rawKey.trim()
  const match = CONFIG_KEYS.find((spec) => spec.canonical === key || spec.aliases.includes(key))
  if (!match) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown config key "${rawKey}". Supported keys: ${CONFIG_KEYS.map((spec) => spec.canonical).join(', ')}.`
    )
  }
  return match
}

type SettingsReply = { settings: Record<string, unknown> }

function readConfigValues(settings: Record<string, unknown>): Record<string, string | number> {
  const resolved = resolveAntigravityHeadlessConfig(settings)
  return {
    'antigravity.delegationMode': resolved.delegationMode,
    'antigravity.headlessAccount': resolved.headlessAccount,
    'antigravity.headlessMaxParallel': resolved.headlessMaxParallel
  }
}

/** Fork: `orca config get|set|list` — CLI access to Antigravity headless mode settings (FORK.md §17). */
export const CONFIG_HANDLERS: Record<string, CommandHandler> = {
  'config get': async ({ client, flags, json }) => {
    const spec = resolveConfigKey(getRequiredStringFlag(flags, 'key'))
    const response = await client.call<SettingsReply>('settings.get')
    const values = readConfigValues(response.result.settings)
    const value = values[spec.canonical]
    printResult(
      { ...response, result: { key: spec.canonical, value } },
      json,
      (out) => `${out.value}`
    )
  },
  'config set': async ({ client, flags, json }) => {
    const spec = resolveConfigKey(getRequiredStringFlag(flags, 'key'))
    const parsed = spec.parse(getRequiredStringFlag(flags, 'value'))
    const response = await client.call<SettingsReply>('settings.update', {
      [spec.settingKey]: parsed
    })
    const values = readConfigValues(response.result.settings)
    const value = values[spec.canonical]
    printResult(
      { ...response, result: { key: spec.canonical, value } },
      json,
      (out) => `${out.key} = ${out.value}`
    )
  },
  'config list': async ({ client, json }) => {
    const response = await client.call<SettingsReply>('settings.get')
    const values = readConfigValues(response.result.settings)
    printResult({ ...response, result: values }, json, (entries) =>
      Object.entries(entries)
        .map(([key, value]) => `${key} = ${value}`)
        .join('\n')
    )
  }
}
