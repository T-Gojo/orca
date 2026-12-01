/** Fork: the sidebar always groups projects under one collapsible section per machine
 *  (this Mac, a paired Windows PC, SSH boxes) once more than one host exists (FORK.md §17). */
export const FORK_GROUP_SIDEBAR_BY_HOST = true

/** Host-scoped collapse keys and host sections apply when filtering hosts, or when the fork groups by host. */
export function isSidebarHostScoped(args: {
  workspaceHostScope: string
  visibleWorkspaceHostIds: readonly string[] | null | undefined
  hostCount: number
}): boolean {
  return (
    args.workspaceHostScope !== 'all' ||
    (args.visibleWorkspaceHostIds ?? null) !== null ||
    (FORK_GROUP_SIDEBAR_BY_HOST && args.hostCount > 1)
  )
}
