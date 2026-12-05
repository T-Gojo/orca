import { defineMethod } from '../../core'
import { MachineChatReleaseParams } from '../../../../../shared/rpc-contract/machine-resources-params'
import type { MachineChatReleaseResult } from '../../../../../shared/diagnostics/machine-resources-types'
import { readMachineResources } from '../../../../resource-governor/machine-resources'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'

// Fork (FORK.md §19): the Resources panel's per-machine view, for this window and paired machines.
export const MACHINE_RESOURCE_METHODS = [
  defineMethod({
    name: 'resources.machine',
    permission: 'workspace',
    params: null,
    handler: async (_params, { runtime }) => readMachineResources(runtime)
  }),
  defineMethod({
    name: 'resources.releaseChat',
    permission: 'workspace',
    params: MachineChatReleaseParams,
    // Stops the chat's agent as the idle sweep would; the chat resumes on its next message.
    // A chat that still owes work keeps running; the panel then offers agentSession.close.
    handler: async ({ sessionId }): Promise<MachineChatReleaseResult> => {
      const host = getStructuredAgentSessionHost()
      if (!host) {
        return { released: false }
      }
      await host.releaseIdleSession(sessionId, true)
      return { released: true }
    }
  })
] as const
