import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { readWorkerResumeSession } from '../runtime/orchestration/db/dispatch-context/worker-follow-up-lineage'
import {
  buildAgyHeadlessCommand,
  headlessAntigravityHandle,
  parseAgyHeadlessStdout
} from './antigravity-headless-command'
import {
  HeadlessConcurrencyPool,
  launchHeadlessAntigravityRun,
  type HeadlessProcessResult
} from './antigravity-headless-runner'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'orca-agy-headless-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function setupDispatch(db: OrchestrationDb, spec: string) {
  const run = db.createRun({
    coordinatorHandle: 'term-coord',
    coordinatorPaneKey: null,
    objective: 'Test headless run'
  })
  const started = db.createStartingWorkerDispatch({
    taskSpec: spec,
    taskTitle: 'Headless test task',
    taskRunId: run.id,
    creator: { kind: 'terminal', handle: 'term-coord' },
    maxDepth: 2,
    startOptions: { agent: 'antigravity', worktree: 'current' }
  })
  const handle = headlessAntigravityHandle(started.dispatch.id)
  db.prepareStartingWorkerAuthority({
    dispatchId: started.dispatch.id,
    handle,
    paneKey: null,
    processIncarnation: handle,
    worktreeId: 'wt-1',
    effects: [],
    setupState: 'not_applicable',
    hostScope: JSON.stringify({ kind: 'local' }),
    terminalOwnership: 'created'
  })
  db.markWorkerDispatchReady(started.dispatch.id, [])
  return { run, ...started, handle }
}

describe('antigravity headless command and runner', () => {
  it('builds inline -p --output-format json commands and switches to stream-json for oversized prompts', () => {
    const inline = buildAgyHeadlessCommand({
      prompt: 'Fix the typo',
      worktreePath: '/tmp/wt',
      model: 'gemini-2.5-flash',
      effort: 'medium',
      conversationId: 'conv-123',
      printTimeoutSec: 300
    })
    expect(inline.inputMode).toBe('inline')
    expect(inline.stdinPayload).toBeNull()
    expect(inline.args).toEqual([
      '-p',
      'Fix the typo',
      '--output-format',
      'json',
      '--model',
      'gemini-2.5-flash',
      '--effort',
      'medium',
      '--conversation',
      'conv-123',
      '--print-timeout',
      '300s',
      '--add-dir',
      '/tmp/wt'
    ])

    const longPrompt = 'x'.repeat(256)
    const streamed = buildAgyHeadlessCommand({
      prompt: longPrompt,
      worktreePath: '/tmp/wt',
      maxInlinePromptBytes: 64
    })
    expect(streamed.inputMode).toBe('stream-json')
    expect(streamed.args).toContain('--input-format')
    expect(streamed.args).toContain('--output-format')
    expect(streamed.args).not.toContain('-p')
    expect(JSON.parse(streamed.stdinPayload!)).toEqual({
      event: 'user',
      message: { content: longPrompt }
    })
  })

  it('parses both json and stream-json agy stdout envelopes', () => {
    const jsonEnvelope = parseAgyHeadlessStdout(
      JSON.stringify({
        conversation_id: 'conv-json',
        status: 'SUCCESS',
        response: 'Done!',
        duration_seconds: 2.5,
        num_turns: 1,
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 }
      }),
      'inline'
    )
    expect(jsonEnvelope).toEqual({
      conversationId: 'conv-json',
      status: 'SUCCESS',
      response: 'Done!',
      durationSeconds: 2.5,
      numTurns: 1,
      usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      error: null
    })

    const ndjson = [
      JSON.stringify({ event: 'init', conversation_id: 'conv-stream' }),
      JSON.stringify({
        event: 'result',
        result: {
          conversation_id: 'conv-stream',
          status: 'SUCCESS',
          response: 'Streamed OK',
          usage: { input_tokens: 50, output_tokens: 10, total_tokens: 60 }
        }
      })
    ].join('\n')
    const parsedStream = parseAgyHeadlessStdout(ndjson, 'stream-json')
    expect(parsedStream?.conversationId).toBe('conv-stream')
    expect(parsedStream?.response).toBe('Streamed OK')
    expect(parsedStream?.status).toBe('SUCCESS')
  })

  it('enforces the per-account headless concurrency cap', async () => {
    const pool = new HeadlessConcurrencyPool()
    const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    let active = 0
    let peak = 0
    const order: number[] = []

    const runSlot = async (index: number, gate?: Promise<void>) => {
      const release = await pool.acquire('antigravity:system', 2, new AbortController().signal)
      active += 1
      peak = Math.max(peak, active)
      order.push(index)
      if (gate) {
        await gate
      }
      active -= 1
      release()
    }

    const p1 = runSlot(1, gates[0].promise)
    const p2 = runSlot(2, gates[1].promise)
    const p3 = runSlot(3)

    await Promise.resolve()
    await Promise.resolve()
    expect(peak).toBe(2)
    expect(order).toEqual([1, 2])

    gates[0].resolve()
    gates[1].resolve()
    await Promise.all([p1, p2, p3])
    expect(peak).toBe(2)
    expect(order).toEqual([1, 2, 3])
  })

  it('reports worker_done, archives output, records conversation_id, and supports escalation on failure', async () => {
    const db = new OrchestrationDb(':memory:')
    const sessionsRoot = await makeTempDir()
    const notify = vi.fn()
    const started = setupDispatch(db, 'Reply with OK')

    const spawner = vi.fn(async (): Promise<HeadlessProcessResult> => ({
      code: 0,
      signal: null,
      stdout: JSON.stringify({
        conversation_id: 'conv-success-1',
        status: 'SUCCESS',
        response: 'OK\n',
        duration_seconds: 1.2,
        num_turns: 1,
        usage: { input_tokens: 100, output_tokens: 5, total_tokens: 105 }
      }),
      stderr: '',
      timedOut: false,
      aborted: false
    }))

    const launch = launchHeadlessAntigravityRun({
      db,
      notify,
      dispatchId: started.dispatch.id,
      runId: started.run.id,
      taskId: started.task.id,
      prompt: 'Reply with OK',
      worktreeId: 'wt-1',
      worktreePath: sessionsRoot,
      accountKey: 'antigravity:system',
      accountLabel: 'system',
      program: '/usr/local/bin/agy',
      env: {},
      maxParallel: 2,
      pool: new HeadlessConcurrencyPool(),
      spawner,
      sessionsRoot,
      homeDir: sessionsRoot
    })
    await launch.done

    // Appears in orchestration check inbox as worker_done and settles the dispatch/task.
    const messages = db.getUnreadMessages(`run:${started.run.id}`, ['worker_done'])
    expect(messages).toHaveLength(1)
    expect(messages[0].type).toBe('worker_done')
    expect(messages[0].body).toContain('OK')
    expect(messages[0].body).toContain('conv-success-1')
    expect(notify).toHaveBeenCalledWith(`run:${started.run.id}`, 'worker_done')

    expect(db.getDispatchContextById(started.dispatch.id)?.status).toBe('completed')
    expect(db.getWorkerDispatch(started.dispatch.id)?.state).toBe('succeeded')

    // Session log persisted on disk and archived for worker-read.
    expect(JSON.parse(await readFile(launch.logPath, 'utf8'))).toMatchObject({
      conversationId: 'conv-success-1',
      status: 'SUCCESS'
    })
    const archive = db.getWorkerTerminalArchive(started.dispatch.id)
    expect(archive?.kind).toBe('transcript_pin')
    expect(archive?.content).toContain('OK')

    // Conversation ID recorded on resume_session so follow-ups pass --conversation.
    const resource = db.getWorkerTerminalResourceByOwner(started.dispatch.id)
    const resumeSession = readWorkerResumeSession(resource)
    expect(resumeSession?.providerSession.id).toBe('conv-success-1')

    // Follow-up run receives --conversation <conversation_id>.
    const followUpDispatch = setupDispatch(db, 'Follow-up tweak')
    const followUpSpawner = vi.fn(async (): Promise<HeadlessProcessResult> => ({
      code: 0,
      signal: null,
      stdout: JSON.stringify({
        conversation_id: 'conv-success-1',
        status: 'SUCCESS',
        response: 'Follow-up done'
      }),
      stderr: '',
      timedOut: false,
      aborted: false
    }))
    const followUpLaunch = launchHeadlessAntigravityRun({
      db,
      notify,
      dispatchId: followUpDispatch.dispatch.id,
      runId: followUpDispatch.run.id,
      taskId: followUpDispatch.task.id,
      prompt: 'Follow-up tweak',
      worktreeId: 'wt-1',
      worktreePath: sessionsRoot,
      accountKey: 'antigravity:system',
      accountLabel: 'system',
      program: '/usr/local/bin/agy',
      env: {},
      conversationId: resumeSession?.providerSession.id ?? null,
      maxParallel: 2,
      pool: new HeadlessConcurrencyPool(),
      spawner: followUpSpawner,
      sessionsRoot,
      homeDir: sessionsRoot
    })
    await followUpLaunch.done
    expect(followUpSpawner).toHaveBeenCalledWith(
      expect.objectContaining({
        args: expect.arrayContaining(['--conversation', 'conv-success-1'])
      })
    )

    // Failure case reports escalation and fails the dispatch.
    const failedDispatch = setupDispatch(db, 'Failing task')
    const failLaunch = launchHeadlessAntigravityRun({
      db,
      notify,
      dispatchId: failedDispatch.dispatch.id,
      runId: failedDispatch.run.id,
      taskId: failedDispatch.task.id,
      prompt: 'Failing task',
      worktreeId: 'wt-1',
      worktreePath: sessionsRoot,
      accountKey: 'antigravity:system',
      accountLabel: 'system',
      program: '/usr/local/bin/agy',
      env: {},
      maxParallel: 2,
      pool: new HeadlessConcurrencyPool(),
      spawner: async () => ({
        code: 1,
        signal: null,
        stdout: JSON.stringify({
          conversation_id: 'conv-err-1',
          status: 'ERROR',
          response: '',
          error: 'quota exceeded'
        }),
        stderr: '',
        timedOut: false,
        aborted: false
      }),
      sessionsRoot,
      homeDir: sessionsRoot
    })
    await failLaunch.done

    const escalations = db.getUnreadMessages(`run:${failedDispatch.run.id}`, ['escalation'])
    expect(escalations).toHaveLength(1)
    expect(escalations[0].body).toContain('quota exceeded')
    expect(db.getDispatchContextById(failedDispatch.dispatch.id)?.status).toBe('failed')
    db.close()
  })
})
