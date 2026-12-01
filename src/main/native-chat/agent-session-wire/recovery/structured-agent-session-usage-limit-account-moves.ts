import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  switchFreeIdentity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'
import type { UsageLimitContinueDeps } from './structured-agent-session-usage-limit-continue-deps'
import { sameAccountHome } from './structured-agent-session-usage-limit-relaunch'

type UsageLimitAccountMove = { cut: string; to: AgentSessionAccountHome; at: number }

/** When each chat was first seen continuing on another account than the one its cut hit. */
export class UsageLimitAccountMoves {
  private readonly moves = new Map<string, UsageLimitAccountMove>()

  constructor(private readonly agentHasOpenWork?: UsageLimitContinueDeps['agentHasOpenWork']) {}

  get(id: string): UsageLimitAccountMove | undefined {
    return this.moves.get(id)
  }

  note(id: string, cut: string, to: AgentSessionAccountHome | null, now: number): void {
    const since = this.moves.get(id)
    if (!to) {
      this.moves.delete(id)
    } else if (since?.cut !== cut || !sameAccountHome(since.to, to)) {
      // Each destination counts from when it was chosen, so an older reading of it never releases.
      this.moves.set(id, { cut, to, at: now })
    }
  }

  /** The agent that hit the limit keeps its account while its work is open: no send replaces it.
   *  Work that cannot be read counts as open. */
  async cutAgentHasOpenWork(id: string, fence: number | undefined): Promise<boolean> {
    return (
      fence !== undefined && (await this.agentHasOpenWork?.(id, fence).catch(() => true)) === true
    )
  }

  /** Asked again before an early send: the agent may have taken on work since the pass. */
  async blocked(id: string, cut: HostUsageLimitCut): Promise<boolean> {
    return (
      this.moves.get(id)?.cut === switchFreeIdentity(cut) &&
      (await this.cutAgentHasOpenWork(id, cut.fence))
    )
  }

  retain(shown: ReadonlySet<string>): void {
    for (const id of this.moves.keys()) {
      if (!shown.has(id)) {
        this.moves.delete(id)
      }
    }
  }

  clear(): void {
    this.moves.clear()
  }
}
