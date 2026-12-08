import { defineMethod } from '../../core'
import { KiroAccountMutationParams } from '../../../../../shared/rpc-contract/kiro-accounts-params'
import { getKiroAccountService } from '../../../../kiro/kiro-account-host'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { beforeAccountSwitch } from '../../../../usage/account-switch-usage-hook'

export const KIRO_ACCOUNT_METHODS = [
  defineMethod({
    name: 'accounts.kiroList',
    permission: 'workspace',
    params: null,
    handler: async () => getKiroAccountService().listAccounts()
  }),
  defineMethod({
    name: 'accounts.kiroAddCurrent',
    permission: 'accounts-admin',
    params: null,
    handler: async () => getKiroAccountService().addCurrentAccount()
  }),
  defineMethod({
    name: 'accounts.kiroBeginSignIn',
    permission: 'accounts-admin',
    params: null,
    handler: async () => getKiroAccountService().beginNewSignIn()
  }),
  defineMethod({
    name: 'accounts.kiroSelect',
    permission: 'accounts-admin',
    params: KiroAccountMutationParams,
    handler: async ({ accountId }, { runtime }) => {
      await beforeAccountSwitch('kiro')
      const state = await getKiroAccountService().selectAccount(accountId)
      // Fork: retire idle kiro ACP children so active chats pick up the newly switched login on their next turn.
      const host = getStructuredAgentSessionHost()
      if (host) {
        await Promise.all(
          host
            .loadedSessionIds()
            .filter((id) => host.sessionAgent(id) === 'kiro')
            .map((id) => host.releaseIdleSession(id, true).catch(() => undefined))
        )
      }
      void runtime
        .getUsageRateLimits()
        ?.refresh()
        .catch(() => undefined)
      return state
    }
  }),
  defineMethod({
    name: 'accounts.kiroRemove',
    permission: 'accounts-admin',
    params: KiroAccountMutationParams,
    handler: async ({ accountId }) => getKiroAccountService().removeAccount(accountId)
  })
] as const
