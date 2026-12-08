import { toast } from 'sonner'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { ManagedDataAccountsState } from '../../../../shared/agent-accounts/managed-account-types'
import type { KiroAccountState } from '../../../../shared/kiro-account-types'
import type { MistralAccountState } from '../../../../shared/mistral-account-types'
import { translate } from '@/i18n/i18n'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import {
  resolveTabAgentAccountPane,
  restartTabAgentOnAccount
} from '@/lib/tab-agent-account-switch'
import {
  selectClaudeProviderAccount,
  selectCodexProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { callKiroAccounts } from '@/runtime/runtime-kiro-accounts-client'
import { callMistralAccounts } from '@/runtime/runtime-mistral-accounts-client'
import { useAppStore } from '@/store/index'
import { handoverActiveStudioSessionToAgent } from './studio-session-handover'

// Fork: shared external account cache & pre-session / mid-session account switch actions (excludes Antigravity).

const LOCAL_OWNER = { kind: 'local' } as const

export type StudioAccountOption = {
  key: string
  id: string | null
  label: string
  sublabel: string | null
  selected: boolean
  usedPercent: number | null
  readOnlyCurrent?: boolean
}

export type ExternalAccountCache = {
  kiro: KiroAccountState | null
  mistral: MistralAccountState | null
  opencode: ManagedDataAccountsState | null
  switchingAgent: TuiAgent | null
}

let cacheSnapshot: ExternalAccountCache = {
  kiro: null,
  mistral: null,
  opencode: null,
  switchingAgent: null
}

const listeners = new Set<() => void>()
let kiroInFlight: Promise<void> | null = null
let mistralInFlight: Promise<void> | null = null
let openCodeInFlight: Promise<void> | null = null

function updateCache(patch: Partial<ExternalAccountCache>): void {
  cacheSnapshot = { ...cacheSnapshot, ...patch }
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeStudioAccountCache(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getStudioAccountCacheSnapshot(): ExternalAccountCache {
  return cacheSnapshot
}

export function isStudioAccountPickerAgent(agent: string | undefined): agent is TuiAgent {
  if (!agent || !isTuiAgent(agent) || agent === 'antigravity') {
    return false
  }
  return (
    agent === 'claude' ||
    agent === 'codex' ||
    agent === 'kiro' ||
    agent === 'mistral-vibe' ||
    agent === 'opencode' ||
    agent === 'opencode2'
  )
}

export function refreshStudioExternalAccounts(agent: TuiAgent, force = false): void {
  if (agent === 'kiro' && (force || (!cacheSnapshot.kiro && !kiroInFlight))) {
    kiroInFlight = callKiroAccounts(LOCAL_OWNER, 'List')
      .then((next) => {
        updateCache({ kiro: next })
      })
      .catch(() => undefined)
      .finally(() => {
        kiroInFlight = null
      })
    return
  }
  if (agent === 'mistral-vibe' && (force || (!cacheSnapshot.mistral && !mistralInFlight))) {
    mistralInFlight = callMistralAccounts(LOCAL_OWNER, 'List')
      .then((next) => {
        updateCache({ mistral: next })
      })
      .catch(() => undefined)
      .finally(() => {
        mistralInFlight = null
      })
    return
  }
  if (
    (agent === 'opencode' || agent === 'opencode2') &&
    (force || (!cacheSnapshot.opencode && !openCodeInFlight))
  ) {
    openCodeInFlight = callRuntimeRpc<{ opencode?: ManagedDataAccountsState }>(
      LOCAL_OWNER,
      'accounts.listData',
      undefined,
      { timeoutMs: 20_000 }
    )
      .then((snapshot) => {
        updateCache({ opencode: snapshot.opencode ?? null })
      })
      .catch(() => undefined)
      .finally(() => {
        openCodeInFlight = null
      })
  }
}

function maybeRestartActiveTerminalTabOnAccount(
  expectedAgent: 'claude' | 'codex',
  accountId: string | null,
  accountLabel: string
): boolean {
  const state = useAppStore.getState()
  const worktreeId = state.activeWorktreeId
  if (!worktreeId) {
    return false
  }
  const unifiedTabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const groups = state.groupsByWorktree[worktreeId] ?? []
  const activeGroupId = state.activeGroupIdByWorktree[worktreeId] ?? groups[0]?.id
  const focused = groups.find((g) => g.id === activeGroupId) ?? groups[0]
  const activeTab =
    (focused?.activeTabId ? unifiedTabs.find((tab) => tab.id === focused.activeTabId) : null) ??
    unifiedTabs[0] ??
    null
  if (!activeTab || activeTab.contentType !== 'terminal') {
    return false
  }
  const pane = resolveTabAgentAccountPane(state, { id: activeTab.id, worktreeId })
  if (!pane || pane.agent !== expectedAgent) {
    return false
  }
  restartTabAgentOnAccount(pane, accountId, accountLabel)
  return true
}

export function openStudioAccountsSettingsPage(): void {
  useAppStore.getState().setActiveView('settings')
}

export async function selectStudioCliAccount(args: {
  agent: TuiAgent
  option: StudioAccountOption
  mode: 'new-conversation' | 'active-session'
}): Promise<boolean> {
  const { agent, option, mode } = args
  if (agent === 'antigravity' || option.selected || option.readOnlyCurrent) {
    return true
  }
  if (cacheSnapshot.switchingAgent !== null) {
    return false
  }
  updateCache({ switchingAgent: agent })
  try {
    const store = useAppStore.getState()
    const agentName = getAgentLabel(agent)
    const notifySwitched = (): void => {
      toast.success(
        translate('studio.accountPicker.switchedToast', '{{agent}} switched to {{account}}', {
          agent: agentName,
          account: option.label
        })
      )
    }

    if (agent === 'claude') {
      await selectClaudeProviderAccount(LOCAL_OWNER, { accountId: option.id, runtime: 'host' })
      await store.fetchSettings()
      void store.refreshClaudeRateLimitsForTarget({ runtime: 'host', wslDistro: null })
      void store.fetchInactiveClaudeAccountUsage()
      if (
        !(
          mode === 'active-session' &&
          maybeRestartActiveTerminalTabOnAccount('claude', option.id, option.label)
        )
      ) {
        notifySwitched()
      }
      return true
    }

    if (agent === 'codex') {
      await selectCodexProviderAccount(LOCAL_OWNER, { accountId: option.id, runtime: 'host' })
      await store.fetchSettings()
      void store.refreshCodexRateLimitsForTarget({ runtime: 'host', wslDistro: null })
      void store.fetchInactiveCodexAccountUsage()
      if (
        !(
          mode === 'active-session' &&
          maybeRestartActiveTerminalTabOnAccount('codex', option.id, option.label)
        )
      ) {
        notifySwitched()
      }
      return true
    }

    if (agent === 'kiro') {
      if (!option.id) {
        return true
      }
      const next = await callKiroAccounts(LOCAL_OWNER, 'Select', option.id)
      updateCache({ kiro: next })
      void window.api.rateLimits?.refresh().catch(() => undefined)
      notifySwitched()
      return true
    }

    if (agent === 'mistral-vibe') {
      if (!option.id) {
        return true
      }
      const next = await callMistralAccounts(LOCAL_OWNER, 'Select', option.id)
      updateCache({ mistral: next })
      void window.api.rateLimits?.refresh().catch(() => undefined)
      notifySwitched()
      return true
    }

    if (agent === 'opencode' || agent === 'opencode2') {
      const next = await callRuntimeRpc<ManagedDataAccountsState>(
        LOCAL_OWNER,
        'accounts.selectData',
        { provider: 'opencode', accountId: option.id },
        { timeoutMs: 20_000 }
      )
      updateCache({ opencode: next })
      void window.api.rateLimits?.refresh().catch(() => undefined)
      if (mode === 'active-session') {
        await handoverActiveStudioSessionToAgent(agent, 'focused')
      } else {
        notifySwitched()
      }
      return true
    }

    return false
  } catch (error) {
    toast.error(
      translate('studio.accountPicker.switchFailedToast', 'Could not switch {{agent}} account', {
        agent: getAgentLabel(agent)
      }),
      { description: error instanceof Error ? error.message : String(error) }
    )
    return false
  } finally {
    updateCache({ switchingAgent: null })
  }
}
