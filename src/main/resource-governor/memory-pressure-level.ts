import { nativeChatIdleStopMs } from '../../shared/native-chat/settings/native-chat-idle-stop'

/** Fork (FORK.md §18): the latest sampled memory-pressure level and what it shortens. */

export type MemoryPressureLevel = 'normal' | 'elevated' | 'critical'

const ELEVATED_IDLE_STOP_MS = 5 * 60_000
const CRITICAL_IDLE_STOP_MS = 2 * 60_000
const FREE_RATIO_CRITICAL = 0.05
const FREE_RATIO_ELEVATED = 0.12

let currentLevel: MemoryPressureLevel = 'normal'

export function currentMemoryPressure(): MemoryPressureLevel {
  return currentLevel
}

export function setMemoryPressure(level: MemoryPressureLevel): void {
  currentLevel = level
}

/** The chat idle-stop window, shortened while memory is tight; `null` (never) still yields then. */
export function pressureAdjustedIdleStopMs(configuredMs: number | null): number | null {
  if (currentLevel === 'normal') {
    return configuredMs
  }
  const cap = currentLevel === 'critical' ? CRITICAL_IDLE_STOP_MS : ELEVATED_IDLE_STOP_MS
  return configuredMs === null ? cap : Math.min(configuredMs, cap)
}

export function classifyFreeRatio(freeRatio: number): MemoryPressureLevel {
  if (freeRatio < FREE_RATIO_CRITICAL) {
    return 'critical'
  }
  return freeRatio < FREE_RATIO_ELEVATED ? 'elevated' : 'normal'
}

/** {@link nativeChatIdleStopMs} under the current memory pressure. */
export function pressureIdleStopMs(
  settings: Parameters<typeof nativeChatIdleStopMs>[0]
): number | null {
  return pressureAdjustedIdleStopMs(nativeChatIdleStopMs(settings))
}
