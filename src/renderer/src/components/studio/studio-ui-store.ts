import { useSyncExternalStore } from 'react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'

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

export type StudioUiState = {
  shellMode: StudioShellMode
  sidebarCollapsed: boolean
  overviewOpen: boolean
  activeDrawer: StudioDrawerId
  newConversationOpen: boolean
  draftAgent: TuiAgent
  draftPermission: StudioPermissionLevel
  draftTargetWorktreeId: string | null
  collapsedProjectIds: Readonly<Record<string, boolean>>
  projectFilterOpen: boolean
  projectFilterQuery: string
  cliModalRequest: StudioCliModalRequest | null
}

const STORAGE_KEY = 'orca.fork.studioUi.v1'

function loadInitialState(): StudioUiState {
  const fallback: StudioUiState = {
    shellMode: 'studio',
    sidebarCollapsed: false,
    overviewOpen: true,
    activeDrawer: 'none',
    newConversationOpen: false,
    draftAgent: 'antigravity',
    draftPermission: 'turbo',
    draftTargetWorktreeId: null,
    collapsedProjectIds: {},
    projectFilterOpen: false,
    projectFilterQuery: '',
    cliModalRequest: null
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
      overviewOpen: record.overviewOpen !== false,
      draftAgent:
        typeof record.draftAgent === 'string' && isTuiAgent(record.draftAgent)
          ? record.draftAgent
          : fallback.draftAgent,
      draftPermission:
        record.draftPermission === 'ask' ||
        record.draftPermission === 'auto' ||
        record.draftPermission === 'turbo'
          ? record.draftPermission
          : 'turbo'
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
        overviewOpen: next.overviewOpen,
        draftAgent: next.draftAgent,
        draftPermission: next.draftPermission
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

export function toggleStudioDrawer(drawer: Exclude<StudioDrawerId, 'none'>): void {
  updateStudioUiState({
    activeDrawer: state.activeDrawer === drawer ? 'none' : drawer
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

export function openStudioNewConversation(worktreeId?: string | null): void {
  updateStudioUiState({
    newConversationOpen: true,
    activeDrawer: 'none',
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
