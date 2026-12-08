import { useSyncExternalStore } from 'react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionContinuationRequest } from '../../../../shared/agent-session/conversation-context/agent-session-continuation'

// Fork: lightweight external store for Antigravity Studio shell chrome (avoids hot AppStore churn).

export type StudioShellMode = 'studio' | 'workbench'
export type StudioDrawerId = 'none' | 'review' | 'files' | 'terminal'
export type StudioPermissionLevel = 'ask' | 'auto' | 'turbo'

export type StudioCliModalRequest =
  | {
      nonce: number
      kind: 'usage'
      agent: TuiAgent
      command: string
    }
  | {
      nonce: number
      kind: 'cli-output'
      agent: TuiAgent
      command: string
      args: string
      cwd?: string
    }

export type StudioTerminalReturnTarget = {
  worktreeId: string
  tabId: string
}

export type StudioUiState = {
  shellMode: StudioShellMode
  sidebarCollapsed: boolean
  /** User-controlled preference for whether the floating Overview card auto-shows in active chats. */
  overviewOpen: boolean
  activeDrawer: StudioDrawerId
  terminalReturnTarget: StudioTerminalReturnTarget | null
  newConversationOpen: boolean
  draftAgent: TuiAgent
  draftPermission: StudioPermissionLevel
  draftTargetWorktreeId: string | null
  draftModelByAgent: Readonly<Record<string, string>>
  draftEffortByAgent: Readonly<Record<string, string>>
  collapsedProjectIds: Readonly<Record<string, boolean>>
  collapsedHostIds: Readonly<Record<string, boolean>>
  projectFilterOpen: boolean
  projectFilterQuery: string
  cliModalRequest: StudioCliModalRequest | null
  continuationRequest: AgentSessionContinuationRequest | null
}

const STORAGE_KEY = 'orca.fork.studioUi.v1'

function parseStringRecord(raw: unknown): Readonly<Record<string, string>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {}
  }
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim()
    }
  }
  return out
}

function parseBooleanRecord(raw: unknown): Readonly<Record<string, boolean>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {}
  }
  const out: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v === true) {
      out[k] = true
    }
  }
  return out
}

function loadInitialState(): StudioUiState {
  const fallback: StudioUiState = {
    shellMode: 'studio',
    sidebarCollapsed: false,
    overviewOpen: true,
    activeDrawer: 'none',
    terminalReturnTarget: null,
    newConversationOpen: false,
    draftAgent: 'antigravity',
    draftPermission: 'turbo',
    draftTargetWorktreeId: null,
    draftModelByAgent: {},
    draftEffortByAgent: {},
    collapsedProjectIds: {},
    collapsedHostIds: {},
    projectFilterOpen: false,
    projectFilterQuery: '',
    cliModalRequest: null,
    continuationRequest: null
  }
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) {
      return fallback
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fallback
    }
    const record: Record<string, unknown> = { ...parsed }
    return {
      ...fallback,
      shellMode: record.shellMode === 'workbench' ? 'workbench' : 'studio',
      sidebarCollapsed: record.sidebarCollapsed === true,
      draftAgent:
        typeof record.draftAgent === 'string' && isTuiAgent(record.draftAgent)
          ? record.draftAgent
          : fallback.draftAgent,
      draftPermission:
        record.draftPermission === 'ask' ||
        record.draftPermission === 'auto' ||
        record.draftPermission === 'turbo'
          ? record.draftPermission
          : 'turbo',
      draftModelByAgent: parseStringRecord(record.draftModelByAgent),
      draftEffortByAgent: parseStringRecord(record.draftEffortByAgent),
      collapsedHostIds: parseBooleanRecord(record.collapsedHostIds)
    }
  } catch {
    return fallback
  }
}

let state: StudioUiState = loadInitialState()
const listeners = new Set<() => void>()

function persist(next: StudioUiState): void {
  try {
    globalThis.localStorage?.setItem(
      STORAGE_KEY,
      JSON.stringify({
        shellMode: next.shellMode,
        sidebarCollapsed: next.sidebarCollapsed,
        draftAgent: next.draftAgent,
        draftPermission: next.draftPermission,
        draftModelByAgent: next.draftModelByAgent,
        draftEffortByAgent: next.draftEffortByAgent,
        collapsedHostIds: next.collapsedHostIds
      })
    )
  } catch {
    // Ephemeral/private storage modes keep in-memory state.
  }
}

export function getStudioUiState(): StudioUiState {
  return state
}

export function updateStudioUiState(patch: Partial<StudioUiState>): void {
  const next: StudioUiState = { ...state, ...patch }
  state = next
  persist(next)
  for (const listener of listeners) {
    listener()
  }
}

export function setStudioDraftModel(
  agent: TuiAgent,
  modelId: string | null,
  effort?: string | null
): void {
  const nextModels = { ...state.draftModelByAgent }
  if (modelId && modelId.trim()) {
    nextModels[agent] = modelId.trim()
  } else {
    delete nextModels[agent]
  }
  const nextEfforts = { ...state.draftEffortByAgent }
  if (effort !== undefined) {
    if (effort && effort.trim()) {
      nextEfforts[agent] = effort.trim()
    } else {
      delete nextEfforts[agent]
    }
  }
  updateStudioUiState({
    draftModelByAgent: nextModels,
    draftEffortByAgent: nextEfforts
  })
}

export function toggleStudioDrawer(drawer: Exclude<StudioDrawerId, 'none'>): void {
  const closing = state.activeDrawer === drawer
  updateStudioUiState({
    activeDrawer: closing ? 'none' : drawer,
    ...(closing ? { terminalReturnTarget: null } : {})
  })
}

export function closeStudioDrawer(): void {
  updateStudioUiState({
    activeDrawer: 'none',
    terminalReturnTarget: null
  })
}

export function toggleStudioProjectCollapsed(projectId: string): void {
  updateStudioUiState({
    collapsedProjectIds: {
      ...state.collapsedProjectIds,
      [projectId]: !state.collapsedProjectIds[projectId]
    }
  })
}

export function toggleStudioHostCollapsed(hostId: string): void {
  updateStudioUiState({
    collapsedHostIds: {
      ...state.collapsedHostIds,
      [hostId]: !state.collapsedHostIds[hostId]
    }
  })
}

export function openStudioNewConversation(worktreeId?: string | null): void {
  updateStudioUiState({
    newConversationOpen: true,
    activeDrawer: 'none',
    terminalReturnTarget: null,
    ...(worktreeId !== undefined ? { draftTargetWorktreeId: worktreeId } : {})
  })
}

let modalNonce = 0

export function openStudioCliModal(
  request:
    | { kind: 'usage'; agent: TuiAgent; command?: string }
    | { kind: 'cli-output'; agent: TuiAgent; command: string; args?: string; cwd?: string }
): void {
  modalNonce += 1
  if (request.kind === 'usage') {
    updateStudioUiState({
      cliModalRequest: {
        nonce: modalNonce,
        kind: 'usage',
        agent: request.agent,
        command: request.command ?? 'usage'
      }
    })
    return
  }
  updateStudioUiState({
    cliModalRequest: {
      nonce: modalNonce,
      kind: 'cli-output',
      agent: request.agent,
      command: request.command,
      args: request.args ?? '',
      ...(request.cwd ? { cwd: request.cwd } : {})
    }
  })
}

export function closeStudioCliModal(): void {
  updateStudioUiState({ cliModalRequest: null })
}

export function openStudioContinuationDialog(request: AgentSessionContinuationRequest): void {
  updateStudioUiState({ continuationRequest: request })
}

export function closeStudioContinuationDialog(): void {
  updateStudioUiState({ continuationRequest: null })
}

function subscribeStudioUi(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useStudioUiSelector<T>(selector: (current: StudioUiState) => T): T {
  return useSyncExternalStore(
    subscribeStudioUi,
    () => selector(state),
    () => selector(state)
  )
}
