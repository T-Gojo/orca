import { LOCAL_EXECUTION_HOST_ID } from '../../../../src/shared/execution-host/execution-host'
import type { HostProfile } from '../../host-catalog/host-profile'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { HostWorktreeInfo } from '../../worktree/catalog/home-worktree-info'
import type { Worktree } from '../../worktree/workspace-list/workspace-list-types'

// Fork: pure per-machine open-project grouping for simplified Studio mobile Home (excludes mirrored remote repos).

export type StudioMobileProjectGroup = {
  key: string
  name: string
  worktrees: Worktree[]
  activeCount: number
  needsYouCount: number
  hasLiveTerminal: boolean
}

export type StudioMobileHostProjectsGroup = {
  host: HostProfile
  connected: boolean
  projects: StudioMobileProjectGroup[]
}

export function isMobileWorktreeLocalToHost(row: Worktree): boolean {
  return !row.hostId || row.hostId === LOCAL_EXECUTION_HOST_ID
}

export function isMobileWorktreeWaiting(row: Worktree): boolean {
  if (row.status === 'permission') {
    return true
  }
  return (row.agents ?? []).some((agent) => agent.state === 'waiting' || agent.state === 'blocked')
}

export function isMobileWorktreeWorking(row: Worktree): boolean {
  if (row.status === 'working' || row.status === 'active') {
    return true
  }
  return (row.agents ?? []).some((agent) => agent.state === 'working')
}

export function buildStudioMobileHostProjects(
  hosts: readonly HostProfile[],
  hostStates: Record<string, ConnectionState>,
  worktreeInfo: Record<string, HostWorktreeInfo>,
  hostFilter: string | null
): StudioMobileHostProjectsGroup[] {
  const groups: StudioMobileHostProjectsGroup[] = []
  for (const host of hosts) {
    if (hostFilter !== null && host.id !== hostFilter) {
      continue
    }
    const connected = hostStates[host.id] === 'connected'
    const rows = (worktreeInfo[host.id]?.rows ?? []).filter(
      (row) => row.isArchived !== true && isMobileWorktreeLocalToHost(row)
    )
    const byProject = new Map<string, StudioMobileProjectGroup>()
    for (const row of rows) {
      const name = row.repo?.trim() || row.displayName?.trim() || 'Workspace'
      const key = `${host.id}::${row.repoId || name}`
      let project = byProject.get(key)
      if (!project) {
        project = {
          key,
          name,
          worktrees: [],
          activeCount: 0,
          needsYouCount: 0,
          hasLiveTerminal: false
        }
        byProject.set(key, project)
      }
      project.worktrees.push(row)
      if (isMobileWorktreeWaiting(row)) {
        project.needsYouCount += 1
      }
      if (isMobileWorktreeWorking(row)) {
        project.activeCount += 1
      }
      if (row.liveTerminalCount > 0) {
        project.hasLiveTerminal = true
      }
    }
    const projects = [...byProject.values()].sort((a, b) => {
      if (a.needsYouCount !== b.needsYouCount) {
        return b.needsYouCount - a.needsYouCount
      }
      if (a.activeCount !== b.activeCount) {
        return b.activeCount - a.activeCount
      }
      if (a.hasLiveTerminal !== b.hasLiveTerminal) {
        return a.hasLiveTerminal ? -1 : 1
      }
      return a.name.localeCompare(b.name)
    })
    if (projects.length > 0 || connected) {
      groups.push({ host, connected, projects })
    }
  }
  return groups
}
