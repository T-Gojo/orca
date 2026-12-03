/** Fork: pure command builder and stdout JSON/NDJSON parser for headless `agy -p` workers (FORK.md §17). */

export const ANTIGRAVITY_HEADLESS_HANDLE_PREFIX = 'antigravity-headless:'
export const MAX_INLINE_PROMPT_BYTES = 64 * 1024
export const DEFAULT_HEADLESS_PRINT_TIMEOUT_SEC = 900

export function headlessAntigravityHandle(dispatchId: string): string {
  return `${ANTIGRAVITY_HEADLESS_HANDLE_PREFIX}${dispatchId}`
}

export function isHeadlessAntigravityHandle(handle: string | null | undefined): boolean {
  return typeof handle === 'string' && handle.startsWith(ANTIGRAVITY_HEADLESS_HANDLE_PREFIX)
}

export type AgyHeadlessInputMode = 'inline' | 'stream-json'

export type AgyHeadlessCommandSpec = {
  args: string[]
  inputMode: AgyHeadlessInputMode
  stdinPayload: string | null
  printTimeoutSec: number
}

export type AgyHeadlessUsage = {
  input_tokens?: number
  output_tokens?: number
  thinking_tokens?: number
  cache_read_tokens?: number
  total_tokens?: number
}

export type AgyHeadlessResult = {
  status: string
  response: string
  conversationId: string | null
  usage: AgyHeadlessUsage | null
  durationSeconds: number | null
  numTurns: number | null
  error: string | null
}

/**
 * Builds the `agy` CLI argv for a single headless worker turn.
 * Prompts within `maxInlinePromptBytes` pass inline with `-p <prompt> --output-format json`;
 * longer prompts pipe one NDJSON user turn via `--input-format stream-json --output-format stream-json`.
 */
export function buildAgyHeadlessCommand(options: {
  prompt: string
  worktreePath: string
  model?: string | null
  effort?: string | null
  conversationId?: string | null
  printTimeoutSec?: number
  permissionArgs?: readonly string[]
  maxInlinePromptBytes?: number
}): AgyHeadlessCommandSpec {
  const maxBytes = options.maxInlinePromptBytes ?? MAX_INLINE_PROMPT_BYTES
  const printTimeoutSec = Math.max(
    10,
    Math.trunc(options.printTimeoutSec ?? DEFAULT_HEADLESS_PRINT_TIMEOUT_SEC)
  )
  const useStreamJson = Buffer.byteLength(options.prompt, 'utf8') > maxBytes
  const commonTail: string[] = [
    ...(options.model ? ['--model', options.model] : []),
    ...(options.effort ? ['--effort', options.effort] : []),
    ...(options.conversationId ? ['--conversation', options.conversationId] : []),
    '--print-timeout',
    `${printTimeoutSec}s`,
    '--add-dir',
    options.worktreePath,
    ...(options.permissionArgs ?? [])
  ]
  if (useStreamJson) {
    return {
      args: ['--input-format', 'stream-json', '--output-format', 'stream-json', ...commonTail],
      inputMode: 'stream-json',
      stdinPayload: `${JSON.stringify({ event: 'user', message: { content: options.prompt } })}\n`,
      printTimeoutSec
    }
  }
  return {
    args: ['-p', options.prompt, '--output-format', 'json', ...commonTail],
    inputMode: 'inline',
    stdinPayload: null,
    printTimeoutSec
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseUsage(raw: unknown): AgyHeadlessUsage | null {
  if (!isRecord(raw)) {
    return null
  }
  const usage: AgyHeadlessUsage = {
    ...(asNumber(raw.input_tokens) !== undefined
      ? { input_tokens: asNumber(raw.input_tokens) }
      : {}),
    ...(asNumber(raw.output_tokens) !== undefined
      ? { output_tokens: asNumber(raw.output_tokens) }
      : {}),
    ...(asNumber(raw.thinking_tokens) !== undefined
      ? { thinking_tokens: asNumber(raw.thinking_tokens) }
      : {}),
    ...(asNumber(raw.cache_read_tokens) !== undefined
      ? { cache_read_tokens: asNumber(raw.cache_read_tokens) }
      : {}),
    ...(asNumber(raw.total_tokens) !== undefined
      ? { total_tokens: asNumber(raw.total_tokens) }
      : {})
  }
  return Object.keys(usage).length > 0 ? usage : null
}

function parseEnvelope(
  raw: unknown,
  fallbackConversationId: string | null = null
): AgyHeadlessResult | null {
  if (!isRecord(raw)) {
    return null
  }
  if (typeof raw.status !== 'string' && typeof raw.response !== 'string') {
    return null
  }
  const conversationId =
    typeof raw.conversation_id === 'string' && raw.conversation_id.trim().length > 0
      ? raw.conversation_id.trim()
      : fallbackConversationId
  return {
    status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
    response: typeof raw.response === 'string' ? raw.response : '',
    conversationId,
    usage: parseUsage(raw.usage),
    durationSeconds: asNumber(raw.duration_seconds) ?? null,
    numTurns: asNumber(raw.num_turns) ?? null,
    error: typeof raw.error === 'string' && raw.error.trim().length > 0 ? raw.error.trim() : null
  }
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Parses stdout from either `--output-format json` or `--output-format stream-json`. */
export function parseAgyHeadlessStdout(
  stdout: string,
  inputMode: AgyHeadlessInputMode = 'inline'
): AgyHeadlessResult | null {
  const trimmed = stdout.trim()
  if (!trimmed) {
    return null
  }
  if (inputMode === 'inline') {
    const direct = parseEnvelope(tryParseJson(trimmed))
    if (direct) {
      return direct
    }
  }
  // Scan NDJSON lines (covers stream-json and any leading diagnostic line before a JSON object).
  let initConversationId: string | null = null
  let resultEnvelope: AgyHeadlessResult | null = null
  let streamedText = ''
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('{')) {
      continue
    }
    const obj = tryParseJson(line)
    if (!isRecord(obj)) {
      continue
    }
    if (
      obj.event === 'init' &&
      typeof obj.conversation_id === 'string' &&
      obj.conversation_id.trim().length > 0
    ) {
      initConversationId = obj.conversation_id.trim()
      continue
    }
    if (obj.event === 'step_update' && isRecord(obj.step_update)) {
      const step = obj.step_update
      if (step.step_type === 'agent_response' && typeof step.text_delta === 'string') {
        streamedText += step.text_delta
      }
      continue
    }
    if (obj.event === 'result' && obj.result) {
      const candidate = parseEnvelope(obj.result, initConversationId)
      if (candidate) {
        resultEnvelope = candidate
      }
      continue
    }
    const direct = parseEnvelope(obj, initConversationId)
    if (direct) {
      resultEnvelope = direct
    }
  }
  if (resultEnvelope && !resultEnvelope.response && streamedText) {
    return { ...resultEnvelope, response: streamedText }
  }
  return resultEnvelope
}

/** Formats a safe display command line (with prompt shortened) for receipts and logs. */
export function formatAgyHeadlessCommandForLog(
  program: string,
  spec: AgyHeadlessCommandSpec
): string {
  const renderedArgs = spec.args.map((arg, index) => {
    const prev = index > 0 ? spec.args[index - 1] : null
    if (prev === '-p') {
      const singleLine = arg.replace(/\s+/g, ' ').trim()
      const preview = singleLine.length > 120 ? `${singleLine.slice(0, 117)}...` : singleLine
      return JSON.stringify(preview)
    }
    return /\s/.test(arg) ? JSON.stringify(arg) : arg
  })
  return [program, ...renderedArgs].join(' ')
}
