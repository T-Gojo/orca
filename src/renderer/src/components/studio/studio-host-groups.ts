import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { PublicKnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../shared/repository/repo-types'

// Fork: partitions Studio sidebar & project-picker repos into This Computer (local) vs Connected Machines (paired/SSH/WSL).

export type StudioRemoteHostGroup = {
  hostId: ExecutionHostId
  environmentId: string | null
  sshTargetId: string | null
  label: string
  kind: 'paired' | 'wsl' | 'ssh' | 'remote'
  gitProjects: Repo[]
  folderConversations: Repo[]
  totalCount: number
}

export type StudioHostPartition = {
  localGitProjects: Repo[]
  localFolderConversations: Repo[]
  remoteSections: StudioRemoteHostGroup[]
}

export function resolveStudioHostLabel(args: {
  hostId: ExecutionHostId
  runtimeEnvironments: readonly PublicKnownRuntimeEnvironment[]
  sshTargetLabels: ReadonlyMap<string, string>
  localLabel: string
}): {
  label: string
  environmentId: string | null
  sshTargetId: string | null
  kind: 'local' | 'paired' | 'wsl' | 'ssh' | 'remote'
} {
  const parsed = parseExecutionHostId(args.hostId)
  if (!parsed || parsed.kind === 'local') {
    return {
      label: args.localLabel,
      environmentId: null,
      sshTargetId: null,
      kind: 'local'
    }
  }
  if (parsed.kind === 'runtime') {
    const env = args.runtimeEnvironments.find((entry) => entry.id === parsed.environmentId)
    const label = env?.name?.trim() || parsed.environmentId
    const kind = env?.source === 'ephemeral-vm' ? 'remote' : 'paired'
    return {
      label,
      environmentId: parsed.environmentId,
      sshTargetId: null,
      kind
    }
  }
  const label = args.sshTargetLabels.get(parsed.targetId)?.trim() || parsed.targetId
  return {
    label,
    environmentId: null,
    sshTargetId: parsed.targetId,
    kind: 'ssh'
  }
}

export function partitionStudioReposByHost(args: {
  repos: readonly Repo[]
  runtimeEnvironments: readonly PublicKnownRuntimeEnvironment[]
  sshTargetLabels: ReadonlyMap<string, string>
  localLabel: string
}): StudioHostPartition {
  const localGitProjects: Repo[] = []
  const localFolderConversations: Repo[] = []
  const remoteMap = new Map<ExecutionHostId, StudioRemoteHostGroup>()

  for (const repo of args.repos) {
    const hostId = getRepoExecutionHostId(repo)
    const folder = isFolderRepo(repo)
    if (hostId === LOCAL_EXECUTION_HOST_ID) {
      if (folder) {
        localFolderConversations.push(repo)
      } else {
        localGitProjects.push(repo)
      }
      continue
    }
    let group = remoteMap.get(hostId)
    if (!group) {
      const resolved = resolveStudioHostLabel({
        hostId,
        runtimeEnvironments: args.runtimeEnvironments,
        sshTargetLabels: args.sshTargetLabels,
        localLabel: args.localLabel
      })
      group = {
        hostId,
        environmentId: resolved.environmentId,
        sshTargetId: resolved.sshTargetId,
        label: resolved.label,
        kind: resolved.kind === 'local' ? 'remote' : resolved.kind,
        gitProjects: [],
        folderConversations: [],
        totalCount: 0
      }
      remoteMap.set(hostId, group)
    }
    if (folder) {
      group.folderConversations.push(repo)
    } else {
      group.gitProjects.push(repo)
    }
    group.totalCount += 1
  }

  const remoteSections = [...remoteMap.values()].toSorted((a, b) => a.label.localeCompare(b.label))
  return {
    localGitProjects,
    localFolderConversations,
    remoteSections
  }
}
