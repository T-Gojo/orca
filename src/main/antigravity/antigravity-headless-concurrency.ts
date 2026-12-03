/** Fork: per-account concurrency semaphore and active-run registry for headless `agy -p` workers (FORK.md §17). */

type QueueWaiter = {
  resolve: () => void
  reject: (error: Error) => void
  cleanup: () => void
}

/** Per-account concurrency semaphore enforcing `antigravity.headlessMaxParallel`. */
export class HeadlessConcurrencyPool {
  private readonly active = new Map<string, number>()
  private readonly queues = new Map<string, QueueWaiter[]>()

  activeCount(accountKey: string): number {
    return this.active.get(accountKey) ?? 0
  }

  async acquire(accountKey: string, maxParallel: number, signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) {
      throw new Error('Aborted before acquiring headless Antigravity slot')
    }
    const limit = Math.max(1, Math.trunc(maxParallel))
    const current = this.active.get(accountKey) ?? 0
    if (current < limit) {
      this.active.set(accountKey, current + 1)
      return () => this.release(accountKey, limit)
    }
    await new Promise<void>((resolve, reject) => {
      const queue = this.queues.get(accountKey) ?? []
      const onAbort = () => {
        const index = queue.indexOf(waiter)
        if (index !== -1) {
          queue.splice(index, 1)
        }
        if (queue.length === 0) {
          this.queues.delete(accountKey)
        }
        reject(new Error('Aborted while queued for headless Antigravity slot'))
      }
      const waiter: QueueWaiter = {
        resolve: () => {
          signal.removeEventListener('abort', onAbort)
          resolve()
        },
        reject: (error) => {
          signal.removeEventListener('abort', onAbort)
          reject(error)
        },
        cleanup: () => signal.removeEventListener('abort', onAbort)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      queue.push(waiter)
      this.queues.set(accountKey, queue)
    })
    return () => this.release(accountKey, limit)
  }

  private release(accountKey: string, limit: number): void {
    const queue = this.queues.get(accountKey)
    const current = this.active.get(accountKey) ?? 0
    if (queue && queue.length > 0 && current <= limit) {
      const next = queue.shift()!
      if (queue.length === 0) {
        this.queues.delete(accountKey)
      }
      next.resolve()
      return
    }
    const remaining = Math.max(0, current - 1)
    if (remaining === 0) {
      this.active.delete(accountKey)
    } else {
      this.active.set(accountKey, remaining)
    }
  }
}

export type ActiveHeadlessAntigravityRun = {
  dispatchId: string
  accountKey: string
  abortController: AbortController
  startedAt: number
  state: 'queued' | 'running'
  done: Promise<void>
}

export const defaultHeadlessConcurrencyPool = new HeadlessConcurrencyPool()
export const activeHeadlessAntigravityRuns = new Map<string, ActiveHeadlessAntigravityRun>()

export function getActiveHeadlessAntigravityRun(
  dispatchId: string
): ActiveHeadlessAntigravityRun | undefined {
  return activeHeadlessAntigravityRuns.get(dispatchId)
}

export function stopActiveHeadlessAntigravityRun(dispatchId: string): boolean {
  const active = activeHeadlessAntigravityRuns.get(dispatchId)
  if (!active) {
    return false
  }
  active.abortController.abort()
  return true
}
