import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { isTuiAgent } from '../../../shared/agent-launch/catalog/tui-agent-config'
import {
  getStudioSeedModels,
  type StudioCliModelDiscoveryResult,
  type StudioDiscoveredCliModel
} from '../../../shared/studio/studio-cli-models'
import { parseAgyModelListing } from '../../antigravity/antigravity-model-listing'
import { parseKiroModelListing } from '../../kiro/kiro-model-listing'
import { buildSearchDirectories, resolveOfficialCliProgram } from './studio-cli-slash-ipc'

// Fork: fast non-interactive at-rest model discovery across TUI & structured official CLIs (Mistral Vibe, Antigravity, Kiro, OpenCode, etc.).

const CACHE_TTL_MS = 120_000
const discoveryCache = new Map<string, { at: number; result: StudioCliModelDiscoveryResult }>()

function humanizeModelAlias(id: string): string {
  return id
    .split(/[-_/]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^(gpt|glm|zai|ai|oss|api|llm)$/i.test(part)) {
        return part.toUpperCase()
      }
      return `${part.charAt(0).toUpperCase()}${part.slice(1)}`
    })
    .join(' ')
}

type VibeCachedCatalogModel = {
  id: string
  label: string
  efforts?: { value: string; label: string }[]
}

async function readVibeCachedModelCatalog(vibeHome: string): Promise<VibeCachedCatalogModel[]> {
  try {
    const raw = await readFile(join(vibeHome, 'model_catalog_cache.json'), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) {
      return []
    }
    const rows: VibeCachedCatalogModel[] = []
    for (const bucket of Object.values(parsed)) {
      if (typeof bucket !== 'object' || bucket === null || !('payload' in bucket)) {
        continue
      }
      const payload = bucket.payload
      if (typeof payload !== 'object' || payload === null || !('models' in payload)) {
        continue
      }
      const list = payload.models
      if (!Array.isArray(list)) {
        continue
      }
      for (const item of list) {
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
            : humanizeModelAlias(id)
        let efforts: { value: string; label: string }[] | undefined
        if (
          'parameters' in item &&
          typeof item.parameters === 'object' &&
          item.parameters !== null
        ) {
          const reasoning = 'reasoning' in item.parameters ? item.parameters.reasoning : undefined
          if (Array.isArray(reasoning)) {
            const mapped = reasoning
              .filter((val): val is string => typeof val === 'string' && val !== 'none')
              .map((val) => ({
                value: val,
                label: `${val.charAt(0).toUpperCase()}${val.slice(1)}`
              }))
            if (mapped.length > 0) {
              efforts = mapped
            }
          }
        }
        rows.push({ id, label, ...(efforts ? { efforts } : {}) })
      }
    }
    return rows
  } catch {
    return []
  }
}

async function discoverMistralVibeModels(): Promise<StudioCliModelDiscoveryResult> {
  const vibeHome = process.env.VIBE_HOME?.trim() || join(homedir(), '.vibe')
  const configPath = join(vibeHome, 'config.toml')
  let activeModel: string | null = null
  const customAliases: string[] = []

  try {
    const raw = await readFile(configPath, 'utf8')
    const activeMatch = /^\s*active_model\s*=\s*"([^"]+)"/m.exec(raw)
    if (activeMatch?.[1]?.trim()) {
      activeModel = activeMatch[1].trim()
    }
    const blocks = raw.split(/^\s*\[\[models\]\]\s*$/m).slice(1)
    for (const block of blocks) {
      const nextSection = block.split(/^\s*\[/m)[0] ?? block
      const aliasMatch = /^\s*(?:alias|name)\s*=\s*"([^"]+)"/m.exec(nextSection)
      if (aliasMatch?.[1]?.trim()) {
        customAliases.push(aliasMatch[1].trim())
      }
    }
  } catch {
    // No custom ~/.vibe/config.toml yet; use built-in Vibe models.
  }

  const cachedModels = await readVibeCachedModelCatalog(vibeHome)
  const cachedById = new Map(cachedModels.map((entry) => [entry.id, entry]))

  const seen = new Set<string>()
  const models: StudioDiscoveredCliModel[] = []
  const standardEfforts = [
    { value: 'low', label: 'Low' },
    { value: 'high', label: 'High' },
    { value: 'max', label: 'Max' }
  ]

  const pushModel = (
    id: string,
    label?: string,
    efforts?: { value: string; label: string }[]
  ): void => {
    if (!id || seen.has(id)) {
      return
    }
    seen.add(id)
    const cached = cachedById.get(id)
    const resolvedEfforts = efforts ?? cached?.efforts ?? standardEfforts
    models.push({
      id,
      label: label ?? cached?.label ?? humanizeModelAlias(id),
      isDefault: activeModel ? id === activeModel : models.length === 0,
      defaultEffort: resolvedEfforts.some((e) => e.value === 'high')
        ? 'high'
        : resolvedEfforts[0]?.value,
      efforts: resolvedEfforts
    })
  }

  if (activeModel) {
    pushModel(activeModel)
  }
  for (const entry of cachedModels) {
    pushModel(entry.id, entry.label, entry.efforts)
  }
  for (const alias of customAliases) {
    pushModel(alias)
  }
  for (const seed of getStudioSeedModels('mistral-vibe')) {
    pushModel(seed.id, seed.label)
  }

  const defaultRow = models.find((m) => m.isDefault) ?? models[0] ?? null
  return {
    agent: 'mistral-vibe',
    models,
    defaultModelId: defaultRow?.id ?? null,
    defaultEffort: defaultRow?.defaultEffort ?? 'high'
  }
}

async function runCliLines(baseBin: string, args: string[], timeoutMs = 12_000): Promise<string> {
  const program = await resolveOfficialCliProgram(baseBin)
  const searchPath = buildSearchDirectories().join(delimiter)
  const res = await runProcess({
    program,
    args,
    env: {
      ...process.env,
      PATH: searchPath,
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
      NO_COLOR: '1',
      CI: '1'
    },
    timeoutMs,
    maxOutputBytes: 512 * 1024
  })
  return res.code === 0 && !res.timedOut ? (res.stdout ?? '') : ''
}

export async function discoverStudioOfficialCliModels(
  rawAgent: unknown
): Promise<StudioCliModelDiscoveryResult> {
  const agent = typeof rawAgent === 'string' && isTuiAgent(rawAgent) ? rawAgent : 'antigravity'
  const cached = discoveryCache.get(agent)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.result
  }

  let result: StudioCliModelDiscoveryResult | null = null

  if (agent === 'mistral-vibe') {
    result = await discoverMistralVibeModels()
  } else if (agent === 'antigravity') {
    const stdout = await runCliLines('agy', ['models'], 15_000).catch(() => '')
    const parsed = stdout ? parseAgyModelListing(stdout) : []
    if (parsed.length > 0) {
      const models: StudioDiscoveredCliModel[] = parsed.map((m, idx) => ({
        id: m.id,
        label: m.label,
        isDefault: idx === 0,
        defaultEffort:
          m.defaultEffort ??
          (m.efforts.some((e) => e.value === 'high') ? 'high' : m.efforts[0]?.value),
        efforts: m.efforts.map((e) => ({ value: e.value, label: e.label }))
      }))
      result = {
        agent,
        models,
        defaultModelId: models[0]?.id ?? null,
        defaultEffort: models[0]?.defaultEffort ?? 'high'
      }
    }
  } else if (agent === 'kiro') {
    const stdout = await runCliLines('kiro-cli', [
      'chat',
      '--list-models',
      '--format',
      'json'
    ]).catch(() => '')
    const parsed = stdout ? parseKiroModelListing(stdout) : []
    if (parsed.length > 0) {
      const models: StudioDiscoveredCliModel[] = parsed.map((m) => ({
        id: m.id,
        label: m.label,
        isDefault: m.isDefault,
        ...(m.defaultEffort ? { defaultEffort: m.defaultEffort } : {}),
        ...(m.efforts.length > 0
          ? { efforts: m.efforts.map((e) => ({ value: e.value, label: e.label })) }
          : {})
      }))
      const def = models.find((m) => m.isDefault) ?? models[0] ?? null
      result = {
        agent,
        models,
        defaultModelId: def?.id ?? null,
        defaultEffort: def?.defaultEffort ?? null
      }
    }
  } else if (agent === 'opencode' || agent === 'opencode2') {
    const bin = agent === 'opencode2' ? 'opencode2' : 'opencode'
    const stdout = await runCliLines(bin, ['models']).catch(() => '')
    const ids = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(
        (line) => Boolean(line) && !line.startsWith('INFO') && /^[a-zA-Z0-9._:/-]+$/.test(line)
      )
    if (ids.length > 0) {
      const models: StudioDiscoveredCliModel[] = ids.slice(0, 60).map((id, idx) => ({
        id,
        label: id,
        isDefault: idx === 0
      }))
      result = { agent, models, defaultModelId: models[0]?.id ?? null, defaultEffort: null }
    }
  }

  if (!result) {
    const seeds = [...getStudioSeedModels(agent)]
    const def = seeds.find((m) => m.isDefault) ?? seeds[0] ?? null
    result = {
      agent,
      models: seeds,
      defaultModelId: def?.id ?? null,
      defaultEffort: def?.defaultEffort ?? null
    }
  }

  if (result.models.length > 0) {
    discoveryCache.set(agent, { at: Date.now(), result })
  }
  return result
}
