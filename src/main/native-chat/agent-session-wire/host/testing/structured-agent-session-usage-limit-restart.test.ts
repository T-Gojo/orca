import { afterEach, expect, it } from 'vitest'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  HOST_TEST_NOW as NOW,
  HOST_TEST_SESSION as SESSION
} from './structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from './structured-agent-session-queued-message-rig.test-fixture'
import { appendUsageLimitedTurn } from './structured-agent-session-usage-limited-turn.test-fixture'

let rig: QueuedMessageTestRig | undefined
afterEach(async () => rig?.dispose())

it('replaces an idle agent whose latest turn hit a usage limit on the next send, once', async () => {
  const current = await createQueuedMessageTestRig({ agent: 'claude', restartable: true })
  rig = current
  await current.settleAccepted(await current.workingSend(), 'one')
  const session = current.host.collaboratorsForTests().sessions.get(SESSION)!
  const limitedFence = session.child!.fence
  await appendUsageLimitedTurn(session.journal, { fence: limitedFence, resetsAt: NOW + 60_000 })
  const starts = current.starts.mock.calls.length

  await current.settleAccepted(await current.workingSend(), 'retry')
  expect(current.starts.mock.calls.length).toBe(starts + 1)
  expect(session.child!.fence).toBeGreaterThan(limitedFence)

  await session.journal.appendItem(
    { provider: 'orca', clientMessageId: 'recovered' },
    { kind: 'turn', turnId: 'recovered', state: 'completed', outcome: 'success', completedAt: NOW },
    { fence: session.child!.fence, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
  )
  await current.settleAccepted(await current.workingSend(), 'follow-up')
  expect(current.starts.mock.calls.length).toBe(starts + 1)
})
