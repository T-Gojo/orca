/** Fork: session-scoped background shell, subagent, and worker snapshot types (FORK.md §13). */

export type BackgroundTaskShellProgress = {
  completedSteps: number | null
  totalSteps: number | null
  percent: number
  label: string
  /** Recent completion rate from successive polls; absent until two samples span enough time. */
  stepsPerMinute?: number
}

export type BackgroundTaskShellRecord = {
  id: string
  paneKey: string
  worktreeId: string | null
  agent: string | null
  command: string
  /** Folder the shell runs in: a leading `cd <dir>` in the command, else the pane's cwd. */
  cwd: string | null
  /** Live log file the panel can `tail -f` in a terminal tab; null when output only lives in the pane. */
  outputPath: string | null
  outputTail: string | null
  progress: BackgroundTaskShellProgress | null
  pid: number | null
  cpuPercent: number | null
  state: 'running' | 'done' | 'failed'
  startedAt: number
  updatedAt: number
  completedAt: number | null
  exitCode: number | null
}

export type BackgroundTaskWorkerRecord = {
  dispatchId: string
  runId: string
  taskId: string | null
  taskTitle: string | null
  displayName: string | null
  objective: string | null
  agent: string | null
  model: string | null
  account: string | null
  state: string
  stage: string | null
  dispatchStatus: string
  paneKey: string | null
  creatorPaneKey: string | null
  worktreeId: string | null
  terminalHandle: string | null
  startedAt: number
  updatedAt: number
  completedAt: number | null
  lastError: string | null
  messageCount: number
}

export type AgentDurationPrior = {
  agent: string
  sampleCount: number
  medianMs: number
  p75Ms: number
}

export type BackgroundTasksSnapshot = {
  shells: BackgroundTaskShellRecord[]
  workers: BackgroundTaskWorkerRecord[]
  priorsByAgent: Record<string, AgentDurationPrior>
  globalPrior: AgentDurationPrior | null
  fetchedAt: number
}
