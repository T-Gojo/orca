import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getAntigravityHeadlessConfig } from '../../antigravity/antigravity-headless-mode'
import { buildDelegationAdvice } from '../../delegation/delegation-advice'
import { readDelegationPreferences } from '../../delegation/delegation-preferences'
import {
  readDelegationUsage,
  refreshDelegationUsageSoon
} from '../../delegation/delegation-service'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { isDelegationAgent } from '../../../shared/delegation/delegation-types'
import {
  sessionPeersMutedHandles,
  type SessionPeersSettingsFields
} from '../../../shared/session-peers/session-peers-settings'

// Fork: in-process loopback prompt-hook handler so agent prompts skip 300ms+ Node CLI cold-starts.

export const HOOK_QUERY_DELEGATION_PATH = '/hook-query/delegation-advice'
export const HOOK_QUERY_SESSION_PEERS_PATH = '/hook-query/session-peers'
const SESSION_PEERS_DISABLED_MARKER = 'session-peers-disabled'
const BRIEF_REPEAT_MS = 30 * 60_000

type PromptHookSettingsRecord = Readonly<Record<string, unknown>>

type PromptHookStore = {
  getSettings(): PromptHookSettingsRecord
  onSettingsChanged?: (listener: (updates: PromptHookSettingsRecord) => void) => () => void
}

function readPeersSettings(store: PromptHookStore): SessionPeersSettingsFields {
  const raw = store.getSettings()
  if (!isRecord(raw)) {
    return {}
  }
  return {
    sessionPeersEnabled:
      typeof raw.sessionPeersEnabled === 'boolean' ? raw.sessionPeersEnabled : undefined,
    sessionPeersMutedHandles: Array.isArray(raw.sessionPeersMutedHandles)
      ? raw.sessionPeersMutedHandles.filter((item): item is string => typeof item === 'string')
      : undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

let activeRuntime: OrcaRuntimeService | null = null
let activeStore: PromptHookStore | null = null
let activeEndpointDir: string | null = null
let unsubscribeSettings: (() => void) | null = null

async function syncDisabledMarker(): Promise<void> {
  const dir = activeEndpointDir
  if (!dir || !activeStore) {
    return
  }
  const markerPath = join(dir, SESSION_PEERS_DISABLED_MARKER)
  const enabled = readPeersSettings(activeStore).sessionPeersEnabled === true
  try {
    if (enabled) {
      await rm(markerPath, { force: true })
    } else {
      await mkdir(dir, { recursive: true })
      await writeFile(markerPath, '1', 'utf8')
    }
  } catch {
    // Best-effort marker; HTTP check remains authoritative.
  }
}

export function registerForkPromptHookRuntime(
  runtime: OrcaRuntimeService,
  store?: PromptHookStore | null
): void {
  activeRuntime = runtime
  activeStore = store ?? null
  unsubscribeSettings?.()
  unsubscribeSettings =
    store?.onSettingsChanged?.((updates) => {
      if ('sessionPeersEnabled' in updates) {
        void syncDisabledMarker()
      }
    }) ?? null
  void syncDisabledMarker()
}

export function noteForkPromptHookEndpointDir(endpointDir: string | null): void {
  activeEndpointDir = endpointDir
  void syncDisabledMarker()
}

async function delegationBriefUnchanged(session: string, key: string): Promise<boolean> {
  if (!/^[\w-]{1,128}$/.test(session)) {
    return false
  }
  const dir = join(tmpdir(), 'orca-delegation-brief')
  const file = join(dir, session)
  const [previous, info] = await Promise.all([
    readFile(file, 'utf8').catch(() => null),
    stat(file).catch(() => null)
  ])
  if (previous === key && info && Date.now() - info.mtimeMs < BRIEF_REPEAT_MS) {
    return true
  }
  await mkdir(dir, { recursive: true })
  await writeFile(file, key, 'utf8')
  return false
}

export async function handleForkPromptHookQuery(
  pathname: string,
  rawBody: unknown
): Promise<{ status: number; json?: { text: string } } | null> {
  if (pathname !== HOOK_QUERY_DELEGATION_PATH && pathname !== HOOK_QUERY_SESSION_PEERS_PATH) {
    return null
  }
  let parsed: Record<string, unknown> = {}
  if (typeof rawBody === 'string') {
    try {
      const candidate: unknown = JSON.parse(rawBody || '{}')
      if (!isRecord(candidate)) {
        return { status: 400 }
      }
      parsed = candidate
    } catch {
      return { status: 400 }
    }
  } else if (isRecord(rawBody)) {
    parsed = rawBody
  } else if (rawBody !== undefined && rawBody !== null) {
    return { status: 400 }
  }

  if (pathname === HOOK_QUERY_SESSION_PEERS_PATH) {
    if (!activeStore) {
      return { status: 503 }
    }
    const settings = readPeersSettings(activeStore)
    const handle = typeof parsed.terminalHandle === 'string' ? parsed.terminalHandle : ''
    const muted = new Set(sessionPeersMutedHandles(settings))
    if (settings.sessionPeersEnabled !== true || (handle && muted.has(handle))) {
      void syncDisabledMarker()
      return { status: 200, json: { text: '' } }
    }
    void syncDisabledMarker()
    // When Connect sessions is explicitly enabled, return 404 so hook uses CLI relay across paired hosts.
    return { status: 404 }
  }

  if (!activeRuntime) {
    return { status: 503 }
  }
  const agent =
    typeof parsed.agent === 'string' && isDelegationAgent(parsed.agent) ? parsed.agent : 'claude'
  const selfAccount = typeof parsed.selfAccount === 'string' ? parsed.selfAccount : undefined
  const session = typeof parsed.session === 'string' ? parsed.session : ''
  const [{ usage }, preferences] = await Promise.all([
    readDelegationUsage(activeRuntime, { refresh: false }),
    readDelegationPreferences()
  ])
  refreshDelegationUsageSoon(activeRuntime, usage)
  const { advice, key } = buildDelegationAdvice(
    preferences,
    usage,
    {
      agent,
      ...(selfAccount ? { accountId: selfAccount === 'system' ? null : selfAccount } : {})
    },
    undefined,
    getAntigravityHeadlessConfig()
  )
  if (advice && session && (await delegationBriefUnchanged(session, key))) {
    return {
      status: 200,
      json: {
        text: '[Orca usage brief: no material change since your last prompt; the last brief still holds]'
      }
    }
  }
  return { status: 200, json: { text: advice } }
}

export async function tryRespondForkPromptHookQuery(
  pathname: string,
  rawBody: unknown,
  res: ServerResponse
): Promise<boolean> {
  const forkQuery = await handleForkPromptHookQuery(pathname, rawBody)
  if (!forkQuery) {
    return false
  }
  if (forkQuery.json) {
    res.writeHead(forkQuery.status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(forkQuery.json))
  } else {
    res.writeHead(forkQuery.status)
    res.end()
  }
  return true
}
