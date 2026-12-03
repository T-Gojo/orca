import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { NativeChatMessage } from '../../shared/native-chat/native-chat-types'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { WorkerTranscriptSnapshotArchive } from '../runtime/orchestration/workers/archives/worker-output-archive'
import type { AgyHeadlessResult, AgyHeadlessUsage } from './antigravity-headless-command'

export type HeadlessProcessResult = {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  aborted: boolean
  spawnError?: string
}

export function headlessAntigravitySessionLogPath(
  dispatchId: string,
  sessionsRoot = join(getAppEnvironment().getPath('userData'), 'antigravity-headless-sessions')
): string {
  return join(sessionsRoot, `${dispatchId}.json`)
}

export async function resolveNativeAgyTranscriptPath(
  conversationId: string | null,
  homeDir: string
): Promise<string | undefined> {
  if (!conversationId || !/^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/.test(conversationId)) {
    return undefined
  }
  const logsDir = join(
    homeDir,
    '.gemini',
    'antigravity-cli',
    'brain',
    conversationId,
    '.system_generated',
    'logs'
  )
  for (const file of ['transcript_full.jsonl', 'transcript.jsonl']) {
    const candidate = join(logsDir, file)
    try {
      await access(candidate)
      return candidate
    } catch {
      // Try next candidate.
    }
  }
  return undefined
}

export function buildHeadlessArchiveSnapshot(args: {
  dispatchId: string
  handle: string
  prompt: string
  startedAt: number
  completedAt: number
  model: string | null
  parsed: AgyHeadlessResult | null
  processResult: HeadlessProcessResult
  errorSummary: string | null
}): WorkerTranscriptSnapshotArchive {
  const userMessage: NativeChatMessage = {
    id: `${args.dispatchId}:prompt`,
    role: 'user',
    blocks: [{ type: 'text', text: args.prompt }],
    timestamp: args.startedAt,
    source: 'transcript'
  }
  const replyText =
    args.parsed?.response?.trim() ||
    args.errorSummary ||
    args.processResult.stderr.trim() ||
    args.processResult.stdout.trim() ||
    '(no output)'
  const usage = args.parsed?.usage
  const assistantMessage: NativeChatMessage = {
    id: `${args.dispatchId}:response`,
    role: 'assistant',
    blocks: [{ type: 'text', text: replyText }],
    timestamp: args.completedAt,
    completedAt: args.completedAt,
    source: 'transcript',
    ...(args.model ? { model: args.model } : {}),
    ...(usage && typeof usage.input_tokens === 'number' && typeof usage.output_tokens === 'number'
      ? {
          usage: {
            inputTokens: usage.input_tokens,
            outputTokens: usage.output_tokens,
            cacheCreationInputTokens: 0,
            cacheReadInputTokens: usage.cache_read_tokens ?? 0
          }
        }
      : {})
  }
  return {
    version: 2,
    agent: 'antigravity',
    processIncarnation: args.handle,
    messages: [userMessage, assistantMessage],
    limited: false,
    warnings: []
  }
}

export function formatHeadlessUsageLine(usage: AgyHeadlessUsage | null): string | null {
  if (!usage) {
    return null
  }
  const parts: string[] = []
  if (usage.input_tokens !== undefined) {
    parts.push(`input=${usage.input_tokens}`)
  }
  if (usage.output_tokens !== undefined) {
    parts.push(`output=${usage.output_tokens}`)
  }
  if (usage.thinking_tokens !== undefined) {
    parts.push(`thinking=${usage.thinking_tokens}`)
  }
  if (usage.total_tokens !== undefined) {
    parts.push(`total=${usage.total_tokens}`)
  }
  return parts.length > 0 ? parts.join(', ') : null
}

export async function persistHeadlessLog(
  path: string,
  record: Record<string, unknown>
): Promise<void> {
  try {
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  } catch (error) {
    console.warn('[antigravity-headless] Failed to write session log:', path, error)
  }
}

export function releaseHeadlessResource(
  db: OrchestrationDb,
  dispatchId: string,
  handle: string,
  snapshot: WorkerTranscriptSnapshotArchive
): void {
  const resource = db.getWorkerTerminalResourceByOwner(dispatchId)
  if (!resource || resource.release_state === 'released') {
    return
  }
  try {
    db.settleDeadWorkerTerminalRelease({
      requestingDispatchId: dispatchId,
      resourceId: resource.id,
      processIncarnation: resource.process_incarnation ?? handle,
      expected: {
        owner_dispatch_id: resource.owner_dispatch_id,
        host_scope: resource.host_scope,
        release_state: resource.release_state,
        retained_reason: resource.retained_reason
      },
      output: () => ({
        kind: 'transcript_pin',
        content: JSON.stringify(snapshot),
        archiveSource: 'transcript',
        archiveStatus: 'captured'
      })
    })
  } catch (error) {
    console.warn(
      '[antigravity-headless] Failed to archive headless worker output:',
      dispatchId,
      error
    )
  }
}
