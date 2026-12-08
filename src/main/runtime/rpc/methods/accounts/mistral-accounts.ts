import { defineMethod } from '../../core'
import { MistralAccountMutationParams } from '../../../../../shared/rpc-contract/mistral-account-params'
import { getMistralAccountService } from '../../../../mistral/mistral-account-host'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'

export const MISTRAL_ACCOUNT_METHODS = [
  defineMethod({
    name: 'accounts.mistralList',
    permission: 'workspace',
    params: null,
    handler: async () => getMistralAccountService().listAccounts()
  }),
  defineMethod({
    name: 'accounts.mistralAddCurrent',
    permission: 'accounts-admin',
    params: null,
    handler: async () => getMistralAccountService().addCurrentAccount()
  }),
  defineMethod({
    name: 'accounts.mistralRemove',
    permission: 'accounts-admin',
    params: MistralAccountMutationParams,
    handler: async ({ accountId }) => getMistralAccountService().removeAccount(accountId)
  }),
  defineMethod({
    name: 'accounts.mistralSelect',
    permission: 'accounts-admin',
    params: MistralAccountMutationParams,
    handler: async ({ accountId }, { runtime }) => {
      const state = await getMistralAccountService().selectAccount(accountId)
      const host = getStructuredAgentSessionHost()
      if (host) {
        await Promise.all(
          host
            .loadedSessionIds()
            .filter((id) => host.sessionAgent(id) === 'mistral-vibe')
            .map((id) => host.releaseIdleSession(id, true).catch(() => undefined))
        )
      }
      void runtime
        .getUsageRateLimits()
        ?.refresh()
        .catch(() => undefined)
      return state
    }
  })
] as const
