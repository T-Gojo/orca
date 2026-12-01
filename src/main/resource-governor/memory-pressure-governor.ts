import { freemem, totalmem } from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import type { Bot } from '../../shared/bot-types'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { releaseHeldBotMail } from '../bots/bot-paused-mail'
import {
  classifyFreeRatio,
  setMemoryPressure,
  type MemoryPressureLevel
} from './memory-pressure-level'

/** Fork (FORK.md §18): under memory pressure, idle chat agents stop sooner and bots pause, so the
 *  user's own agent work keeps the RAM. Bots it paused resume once memory stays normal. */

type GovernorRuntime = Parameters<typeof releaseHeldBotMail>[0] & {
  bots: {
    list: () => Bot[]
    update: (botId: string, edit: { paused: boolean }) => Promise<Bot>
  }
}

// Close watch while memory is tight or bots wait to resume; calm samples back off to 2 minutes.
const ACTIVE_SAMPLE_MS = 30_000
const MAX_IDLE_SAMPLE_MS = 120_000
// Two elevated samples (~1 min) before pausing; ten normal samples (~5 min) before resuming.
const PAUSE_AFTER_ELEVATED_SAMPLES = 2
const RESUME_AFTER_NORMAL_SAMPLES = 10

async function readLinuxAvailableRatio(): Promise<number | null> {
  const text = await readFile('/proc/meminfo', 'utf8').catch(() => null)
  const total = /MemTotal:\s+(\d+)/.exec(text ?? '')?.[1]
  const available = /MemAvailable:\s+(\d+)/.exec(text ?? '')?.[1]
  return total && available ? Number(available) / Number(total) : null
}

async function readSysctl(name: string): Promise<string | null> {
  const result = await runProcess({
    program: '/usr/sbin/sysctl',
    args: ['-n', name],
    timeoutMs: 2_000,
    maxOutputBytes: 256
  }).catch(() => null)
  return result?.code === 0 ? result.stdout.trim() : null
}

const SWAP_GROWTH_MB = 128
const SWAP_FULL_RATIO = 0.92
let lastSwapUsedMb: number | null = null

/** `vm.swapusage` reads "total = 12288.00M  used = 10746.12M  free = …"; old swap alone is not pressure. */
export function isSwapping(swapUsage: string | null): boolean {
  const total = Number.parseFloat(/total = ([\d.]+)M/.exec(swapUsage ?? '')?.[1] ?? '')
  const used = Number.parseFloat(/used = ([\d.]+)M/.exec(swapUsage ?? '')?.[1] ?? '')
  if (!Number.isFinite(total) || !Number.isFinite(used) || total <= 0) {
    return false
  }
  const grew = lastSwapUsedMb !== null && used - lastSwapUsedMb >= SWAP_GROWTH_MB
  lastSwapUsedMb = used
  return grew || used / total >= SWAP_FULL_RATIO
}

export async function sampleMemoryPressure(): Promise<MemoryPressureLevel> {
  if (process.platform === 'darwin') {
    // Why the kernel level: macOS keeps "free" memory near zero by design, so ratios misread it.
    const level = Number.parseInt(
      (await readSysctl('kern.memorystatus_vm_pressure_level')) ?? '',
      10
    )
    if (level >= 4) {
      return 'critical'
    }
    // The kernel often stays "normal" on a 16 GB Mac while it swaps hard; actively growing swap is the real signal.
    return level === 2 || isSwapping(await readSysctl('vm.swapusage')) ? 'elevated' : 'normal'
  }
  const ratio =
    process.platform === 'linux' ? await readLinuxAvailableRatio() : freemem() / totalmem()
  return ratio === null ? 'normal' : classifyFreeRatio(ratio)
}

function pausedStoreFile(): string {
  return join(getProfileUserDataPath(), 'memory-pressure-paused-bots.json')
}

export function startMemoryPressureGovernor(runtime: GovernorRuntime): () => void {
  let autoPaused = new Set<string>()
  let elevatedStreak = 0
  let normalStreak = 0
  let busy = false
  const ready = readFile(pausedStoreFile(), 'utf8')
    .then((text) => {
      const ids: unknown = JSON.parse(text)
      autoPaused = new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
    })
    .catch(() => undefined)
  const persist = (): Promise<void> =>
    writeFile(pausedStoreFile(), JSON.stringify([...autoPaused])).catch(() => undefined)

  const pauseBots = async (): Promise<void> => {
    const targets = runtime.bots.list().filter((bot) => !bot.paused)
    for (const bot of targets) {
      await runtime.bots
        .update(bot.id, { paused: true })
        .then(() => autoPaused.add(bot.id))
        .catch(() => undefined)
    }
    if (targets.length > 0) {
      console.info('[memory-governor] paused bots under memory pressure', { count: targets.length })
      await persist()
    }
  }

  const resumeBots = async (): Promise<void> => {
    const byId = new Map(runtime.bots.list().map((bot) => [bot.id, bot]))
    for (const id of autoPaused) {
      const bot = byId.get(id)
      // A bot the user resumed or deleted meanwhile is left alone.
      if (bot?.paused) {
        await runtime.bots
          .update(id, { paused: false })
          .then((resumed) => releaseHeldBotMail(runtime, resumed))
          .catch(() => undefined)
      }
    }
    console.info('[memory-governor] memory is normal again; resumed auto-paused bots', {
      count: autoPaused.size
    })
    autoPaused = new Set()
    await persist()
  }

  let delayMs = ACTIVE_SAMPLE_MS
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const tick = async (): Promise<void> => {
    if (busy) {
      return
    }
    busy = true
    let watching = true
    try {
      await ready
      const currentLevel = await sampleMemoryPressure()
      setMemoryPressure(currentLevel)
      elevatedStreak = currentLevel === 'normal' ? 0 : elevatedStreak + 1
      normalStreak = currentLevel === 'normal' ? normalStreak + 1 : 0
      if (
        currentLevel === 'critical' ||
        (currentLevel === 'elevated' && elevatedStreak >= PAUSE_AFTER_ELEVATED_SAMPLES)
      ) {
        await pauseBots()
      } else if (normalStreak >= RESUME_AFTER_NORMAL_SAMPLES && autoPaused.size > 0) {
        await resumeBots()
      }
      watching = currentLevel !== 'normal' || autoPaused.size > 0
    } finally {
      busy = false
    }
    delayMs = watching ? ACTIVE_SAMPLE_MS : Math.min(delayMs * 2, MAX_IDLE_SAMPLE_MS)
    schedule()
  }

  const schedule = (): void => {
    if (stopped) {
      return
    }
    timer = setTimeout(() => void tick(), delayMs)
    timer.unref?.()
  }

  void tick()
  return () => {
    stopped = true
    if (timer) {
      clearTimeout(timer)
    }
  }
}
