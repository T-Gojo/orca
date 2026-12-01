import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  agentSessionAccountHomePath,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type {
  UsageLimitAccountAttributionHost as AttributionHost,
  UsageLimitAccountScope
} from './structured-agent-session-usage-limit-account-scope'

/** Shared by every chat of a sweep pass and keyed by source witness: work scales with accounts and
 *  their changes, not chats. */
export class UsageLimitPassReads {
  private launchHomes = new Map<string, Promise<AgentSessionAccountHome | null>>()
  private readings = new Map<string, Promise<UsageLimitAccountScope | undefined>>()

  /** Launch homes and readings resolve again, once each, from here on. */
  begin(): void {
    this.launchHomes = new Map()
    this.readings = new Map()
  }

  /** Off WSL a launch home follows only the provider's selection, never the chat. */
  launchHome(
    host: AttributionHost,
    record: AgentSessionRecord,
    witness: string | undefined
  ): Promise<AgentSessionAccountHome | null> {
    const target = JSON.stringify([witness, record.provider])
    let launch = this.launchHomes.get(target)
    if (!launch) {
      launch = (async () => (await host.launchAccountHome?.(record)) ?? null)()
      this.launchHomes.set(target, launch)
    }
    return launch
  }

  async reading(
    host: AttributionHost,
    record: AgentSessionRecord,
    witness: string | undefined,
    home: AgentSessionAccountHome | null
  ): Promise<UsageLimitAccountScope | undefined> {
    const read = host.usageLimitAutoContinue?.accountUsage
    const path = agentSessionAccountHomePath(home)
    if (!read || !home || !path) {
      return undefined
    }
    const key = JSON.stringify([witness, record.provider, path])
    let reading = this.readings.get(key)
    if (!reading) {
      reading = read(record.provider, home)
      this.readings.set(key, reading)
    }
    return reading
  }
}
