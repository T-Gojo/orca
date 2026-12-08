import React from 'react'
import { ChevronDown, ChevronRight, Laptop, Server } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { StudioProjectSection } from './StudioProjectConversations'
import type { StudioRemoteHostGroup } from './studio-host-groups'
import { toggleStudioHostCollapsed, useStudioUiSelector } from './studio-ui-store'

// Fork: collapsible per-machine section in Studio sidebar separating connected remote/paired hosts from local projects.

export function StudioRemoteHostSection(props: {
  group: StudioRemoteHostGroup
  filterQuery: string
  activeWorktreeId: string | null
  newConversationOpen: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const collapsed = useStudioUiSelector((s) => Boolean(s.collapsedHostIds[props.group.hostId]))
  const connectionState = useRuntimeHostStatusSelector(
    props.group.environmentId,
    runtimeHostConnectionStateForEntry
  )

  const statusTone =
    props.group.environmentId === null
      ? 'bg-muted-foreground/60'
      : connectionState === 'connected'
        ? 'bg-status-success'
        : connectionState === 'checking' || connectionState === 'reconnecting'
          ? 'bg-status-warning'
          : 'bg-muted-foreground/40'

  const statusLabel =
    props.group.environmentId === null
      ? t('studio.sidebar.hostSsh', 'SSH')
      : connectionState === 'connected'
        ? t('studio.sidebar.hostConnected', 'Connected')
        : connectionState === 'checking' || connectionState === 'reconnecting'
          ? t('studio.sidebar.hostReconnecting', 'Connecting')
          : t('studio.sidebar.hostOffline', 'Offline')

  const isExpanded = !collapsed || props.filterQuery.trim().length > 0

  return (
    <div data-studio-remote-host={props.group.hostId} className="flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => toggleStudioHostCollapsed(props.group.hostId)}
        title={`${props.group.label} · ${statusLabel}`}
        className="flex w-full items-center justify-between gap-1.5 rounded-md border border-studio-sidebar-border bg-studio-card/60 px-2 py-1 text-left text-xs transition-colors hover:bg-accent/60"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {isExpanded ? (
            <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
          )}
          {props.group.kind === 'paired' ? (
            <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Server className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate font-medium text-foreground">{props.group.label}</span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          <span className={cn('size-1.5 rounded-full', statusTone)} aria-hidden="true" />
          <span className="rounded-full bg-secondary px-1.5 py-0.5 text-3xs font-medium text-muted-foreground">
            {props.group.totalCount}
          </span>
        </span>
      </button>

      {isExpanded ? (
        <div className="ms-1.5 flex flex-col gap-1 border-s border-studio-sidebar-border ps-1.5">
          {props.group.gitProjects.map((repo) => (
            <StudioProjectSection
              key={repo.id}
              repo={repo}
              filterQuery={props.filterQuery}
              activeWorktreeId={props.activeWorktreeId}
              newConversationOpen={props.newConversationOpen}
            />
          ))}
          {props.group.folderConversations.map((repo) => (
            <StudioProjectSection
              key={repo.id}
              repo={repo}
              filterQuery={props.filterQuery}
              activeWorktreeId={props.activeWorktreeId}
              newConversationOpen={props.newConversationOpen}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
