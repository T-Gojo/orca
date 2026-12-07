import type { ReaderSlot } from './journal-sql-reader-slot'

// Fork: retire idle SQL reader workers after 60s so UtilityWorkerHost can exit to 0 MB when quiet.

const IDLE_REAP_MS = 60_000

export class JournalSqlReaderIdleReaper {
  private timer?: ReturnType<typeof setTimeout>

  schedule(reap: () => boolean): void {
    this.cancel()
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (reap()) {
        this.schedule(reap)
      }
    }, IDLE_REAP_MS)
    this.timer.unref?.()
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
  }
}

export function awaitJournalGate(current: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    return current
  }
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', aborted)
    const aborted = () => {
      cleanup()
      reject(signal.reason)
    }
    signal.addEventListener('abort', aborted, { once: true })
    void current.then(
      () => {
        cleanup()
        resolve()
      },
      (error: unknown) => {
        cleanup()
        reject(error)
      }
    )
    if (signal.aborted) {
      aborted()
    }
  })
}

export function evictIdleJournalReaderSlots(args: {
  slots: ReaderSlot[]
  retiring: Set<Promise<void>>
  replaced: { receivedBytes: number; consumedBytes: number; creditWaitsExpired: number }
  forkSlot?: ReaderSlot
  conversionSlot?: ReaderSlot
}): boolean {
  const { slots, retiring, replaced, forkSlot, conversionSlot } = args
  let hasBusy = false
  for (let index = slots.length - 1; index >= 0; index--) {
    const candidate = slots[index]!
    if (candidate === forkSlot || candidate === conversionSlot || candidate.pendingCount > 0) {
      hasBusy = true
      continue
    }
    const [evicted] = slots.splice(index, 1)
    const stats = evicted!.admissionStats()
    replaced.receivedBytes += stats.receivedBytes
    replaced.consumedBytes += stats.consumedBytes
    replaced.creditWaitsExpired += stats.creditWaitsExpired
    const closed = evicted!.close().finally(() => retiring.delete(closed))
    retiring.add(closed)
  }
  return hasBusy && slots.length > 0
}
