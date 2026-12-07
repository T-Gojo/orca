import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { UsageSourceRollup } from '../../shared/account-usage-ledger-types'
import {
  collectAntigravityIdeUsage,
  exportAntigravityIdeUsageCache,
  hydrateAntigravityIdeUsageCache,
  type PersistedAntigravityIdeCache
} from '../antigravity/antigravity-ide-usage'
import {
  collectAntigravityUsage,
  exportAntigravityUsageCache,
  hydrateAntigravityUsageCache
} from '../antigravity/antigravity-session-usage'
import {
  applyRustKiroExtracts,
  collectKiroCliUsage,
  exportKiroUsageCache,
  hydrateKiroUsageCache,
  type RustKiroSessionExtract
} from '../kiro/kiro-cli-session-usage'
import {
  applyRustVibeExtracts,
  collectMistralVibeUsage,
  exportVibeUsageCache,
  hydrateVibeUsageCache,
  type RustVibeSessionExtract
} from '../mistral/vibe-session-usage'
import { runRustEngine } from '../rust-engine/rust-engine-binary'
import { tokensPerStep } from './account-usage-buckets'

// Fork: disk-persisted + Rust-accelerated account source collector (eliminates 3.8 GB 10-min cold re-reads).

const CACHE_FILE_NAME = 'orca-fork-account-sources-cache-v1.json'

type PersistedForkSourcesCache = {
  version: 1
  kiro: Record<string, { stamp: string; rollups: UsageSourceRollup[] }>
  antigravity: Record<string, { mtimeMs: number; rollups: UsageSourceRollup[] }>
  antigravityCliSteps?: { mtimeMs: number; steps: number } | null
  antigravityIde: PersistedAntigravityIdeCache | null
  mistral: Record<string, { stamp: string; rollups: UsageSourceRollup[] }>
}

type RustScanOutput = {
  kiro: RustKiroSessionExtract[]
  vibe: RustVibeSessionExtract[]
}

let hydratedCachePath: string | null = null
let lastSavedFingerprint = ''

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function ensureHydrated(cacheDir?: string): Promise<string | null> {
  if (!cacheDir) {
    return null
  }
  const filePath = join(cacheDir, CACHE_FILE_NAME)
  if (hydratedCachePath === filePath) {
    return filePath
  }
  hydratedCachePath = filePath
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (isRecord(parsed) && parsed.version === 1) {
      if (isRecord(parsed.kiro)) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: persisted cache entries written by persistHydrated with version === 1.
        hydrateKiroUsageCache(parsed.kiro as PersistedForkSourcesCache['kiro'])
      }
      if (isRecord(parsed.antigravity)) {
        const cliSteps =
          isRecord(parsed.antigravityCliSteps) &&
          typeof parsed.antigravityCliSteps.mtimeMs === 'number' &&
          typeof parsed.antigravityCliSteps.steps === 'number'
            ? {
                mtimeMs: parsed.antigravityCliSteps.mtimeMs,
                steps: parsed.antigravityCliSteps.steps
              }
            : null
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: persisted cache entries written by persistHydrated with version === 1.
        const agyConversations = parsed.antigravity as PersistedForkSourcesCache['antigravity']
        hydrateAntigravityUsageCache(agyConversations, cliSteps)
      }
      if (isRecord(parsed.antigravityIde)) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: persisted cache entries written by persistHydrated with version === 1.
        hydrateAntigravityIdeUsageCache(parsed.antigravityIde as PersistedAntigravityIdeCache)
      }
      if (isRecord(parsed.mistral)) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: persisted cache entries written by persistHydrated with version === 1.
        hydrateVibeUsageCache(parsed.mistral as PersistedForkSourcesCache['mistral'])
      }
      lastSavedFingerprint = raw
    }
  } catch {
    // Missing or corrupt cache starts cold once and writes fresh below.
  }
  return filePath
}

async function persistHydrated(cacheDir: string, filePath: string): Promise<void> {
  const agyExport = exportAntigravityUsageCache()
  const payload: PersistedForkSourcesCache = {
    version: 1,
    kiro: exportKiroUsageCache(),
    antigravity: agyExport.conversations,
    antigravityCliSteps: agyExport.cliSteps,
    antigravityIde: exportAntigravityIdeUsageCache(),
    mistral: exportVibeUsageCache()
  }
  const serialized = JSON.stringify(payload)
  if (serialized === lastSavedFingerprint) {
    return
  }
  try {
    await mkdir(cacheDir, { recursive: true })
    const tmpPath = `${filePath}.tmp-${process.pid}`
    await writeFile(tmpPath, serialized, 'utf8')
    await rename(tmpPath, filePath)
    lastSavedFingerprint = serialized
  } catch {
    // Non-fatal: in-memory cache still serves this worker lifetime.
  }
}

export async function collectForkAccountSources(cacheDir?: string): Promise<{
  kiro: UsageSourceRollup[]
  antigravity: UsageSourceRollup[]
  mistral: UsageSourceRollup[]
}> {
  const filePath = await ensureHydrated(cacheDir)
  const home = homedir()
  const kiroHome = join(home, '.kiro')
  const vibeHome = process.env.VIBE_HOME ?? join(home, '.vibe')

  const kiroStamps: Record<string, string> = {}
  for (const [k, v] of Object.entries(exportKiroUsageCache())) {
    kiroStamps[k] = v.stamp
  }
  const vibeStamps: Record<string, string> = {}
  for (const [k, v] of Object.entries(exportVibeUsageCache())) {
    vibeStamps[k] = v.stamp
  }

  const rustRes = await runRustEngine(['scan-fork-usage'], {
    stdin: JSON.stringify({ kiroHome, vibeHome, kiroStamps, vibeStamps }),
    timeoutMs: 30_000,
    maxOutputBytes: 64 * 1024 * 1024
  }).catch(() => null)

  if (rustRes && rustRes.code === 0 && !rustRes.timedOut && rustRes.stdout) {
    try {
      const parsed: unknown = JSON.parse(rustRes.stdout)
      if (isRecord(parsed)) {
        if (Array.isArray(parsed.kiro)) {
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: emitted by orca-rust-engine scan-fork-usage KiroExtract serializer.
          applyRustKiroExtracts(parsed.kiro as RustScanOutput['kiro'])
        }
        if (Array.isArray(parsed.vibe)) {
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: emitted by orca-rust-engine scan-fork-usage VibeExtract serializer.
          applyRustVibeExtracts(parsed.vibe as RustScanOutput['vibe'])
        }
      }
    } catch {
      // JS collectors below fill any remaining misses.
    }
  }

  const kiro = collectKiroCliUsage(kiroHome)
  const mistral = collectMistralVibeUsage(vibeHome)
  const { rollups: agyCli, cliStepCount } = collectAntigravityUsageWithSteps(home)
  const perStep = tokensPerStep(agyCli, cliStepCount)
  const antigravity = perStep ? [...agyCli, ...collectAntigravityIdeUsage(perStep, home)] : agyCli

  if (cacheDir && filePath) {
    await persistHydrated(cacheDir, filePath)
  }

  return { kiro, antigravity, mistral }
}

function collectAntigravityUsageWithSteps(home: string): {
  rollups: UsageSourceRollup[]
  cliStepCount: number
} {
  const rollups = collectAntigravityUsage(home)
  const cliStepCount = exportAntigravityUsageCache().cliSteps?.steps ?? 0
  return { rollups, cliStepCount }
}
