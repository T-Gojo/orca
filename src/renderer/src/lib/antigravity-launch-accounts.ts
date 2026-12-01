import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import type { AntigravityAccountState } from '../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { AgentLaunchAccount } from './agent-launch-accounts'

const LOCAL_OWNER = { kind: 'local' } as const
const HOST_TARGET = { runtime: 'host' } as const

/**
 * Saved Antigravity accounts on this machine, read while the menu is open. Empty unless there is
 * a choice to make: agy keeps one keyring login, so picking an account switches it for every pane.
 */
export function useAntigravityLaunchAccounts(enabled: boolean): AgentLaunchAccount[] {
  const t = useTranslate()
  const [state, setState] = useState<AntigravityAccountState | null>(null)
  useEffect(() => {
    if (!enabled) {
      return
    }
    let cancelled = false
    callAntigravityAccounts(LOCAL_OWNER, HOST_TARGET, 'List').then(
      (next) => {
        if (!cancelled) {
          setState(next)
        }
      },
      (error: unknown) => {
        // No saved accounts or no agy here: the row keeps its one-click launch.
        // Fork: but a failing read (e.g. agy's keyring-unavailable marker) must not hide the picker silently.
        const message = error instanceof Error ? error.message : String(error)
        if (!cancelled && /keyring|keychain|credential/i.test(message)) {
          toast.error(
            translate(
              'auto.lib.antigravityLaunchAccounts.listFailed',
              'Could not read Antigravity accounts'
            ),
            { description: message }
          )
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [enabled])
  if (!state || state.accounts.length < 2) {
    return []
  }
  return state.accounts.map((account) => ({
    id: account.id,
    label:
      account.email ??
      t('auto.components.status.bar.antigravityAccounts.unnamed', 'Antigravity account'),
    selected: account.id === state.activeAccountId
  }))
}

/** Switches Antigravity's login to `accountId` before a launch; false when the switch failed. */
export async function switchAntigravityAccountForLaunch(
  accounts: AgentLaunchAccount[],
  accountId: string | null
): Promise<boolean> {
  const account = accounts.find((entry) => entry.id === accountId)
  if (!account || !accountId) {
    return true
  }
  try {
    // Fork: select even a row shown as current; the list may be stale and Select is a no-op when it isn't.
    await callAntigravityAccounts(LOCAL_OWNER, HOST_TARGET, 'Select', accountId)
    if (account.selected) {
      return true
    }
    toast(
      translate(
        'auto.lib.antigravityLaunchAccounts.switched',
        'Antigravity switched to {{value0}}',
        {
          value0: account.label
        }
      ),
      {
        description: translate(
          'auto.lib.antigravityLaunchAccounts.switchedAll',
          'Antigravity keeps one login, so other Antigravity terminals use this account from their next request.'
        )
      }
    )
    return true
  } catch (error) {
    toast.error(
      translate(
        'auto.lib.antigravityLaunchAccounts.switchFailed',
        'Could not switch Antigravity account'
      ),
      { description: error instanceof Error ? error.message : String(error) }
    )
    return false
  }
}
