import React from 'react'
import {
  Bot,
  Cpu,
  Link2,
  Link2Off,
  LoaderCircle,
  MessagesSquare,
  SquareTerminal,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { MachineResourceRow } from '../../../../../shared/diagnostics/machine-resources-types'
import { formatCpu, formatMemory } from '../../status-bar/resources/popover/resource-usage-metrics'
import { AgentIcon } from '../../agent/icons/AgentIcon'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { canCloseRow, isRowActive } from './machine-resource-actions'
import { canOpenRow, openRow } from './machine-resource-navigation'
import type { MachineEntry } from './use-machine-resources'
import { useSessionPeersSettings } from './use-session-peers-settings'

// Fork (FORK.md §19): one machine's RAM, then what holds it, largest first.

function platformName(platform: string, t: ReturnType<typeof useTranslate>): string {
  if (platform === 'darwin') {
    return t('rightSidebar.resources.platformMac', 'Mac')
  }
  if (platform === 'win32') {
    return t('rightSidebar.resources.platformWindows', 'Windows')
  }
  return t('rightSidebar.resources.platformLinux', 'Linux')
}

function RowIcon({ row }: { row: MachineResourceRow }): React.JSX.Element {
  const cls = 'size-3.5 shrink-0 text-muted-foreground'
  // The CLI's own logo (Claude Code, Codex, Antigravity, Kiro, …); plain shells keep the terminal glyph.
  if (row.kind !== 'other-agents' && (isTuiAgent(row.agent) || row.agent === 'dsb')) {
    return (
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        <AgentIcon agent={row.agent} size={14} />
      </span>
    )
  }
  if (row.kind === 'chat') {
    return <MessagesSquare aria-hidden="true" className={cls} />
  }
  if (row.kind === 'other-agents') {
    return <Bot aria-hidden="true" className={cls} />
  }
  return <SquareTerminal aria-hidden="true" className={cls} />
}

function PeerToggle({
  muted,
  name,
  onToggle
}: {
  muted: boolean
  name: string
  onToggle: (mute: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = muted
    ? t('rightSidebar.resources.connectSession', 'Connect {{name}} to the other sessions', { name })
    : t('rightSidebar.resources.keepApart', 'Keep {{name}} apart from the other sessions', { name })
  return (
    <Button
      variant={muted ? 'ghost' : 'ghost-muted'}
      size="icon-xs"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation()
        onToggle(!muted)
      }}
    >
      {muted ? <Link2Off className="text-muted-foreground" /> : <Link2 />}
    </Button>
  )
}

export function MachineResourcesSection({
  entry,
  activeOnly,
  pending,
  stillWorking,
  onClose,
  onForceStop
}: {
  entry: MachineEntry
  activeOnly: boolean
  pending: ReadonlySet<string>
  stillWorking: ReadonlySet<string>
  onClose: (entry: MachineEntry, row: MachineResourceRow, active: boolean) => void
  onForceStop: (entry: MachineEntry, row: MachineResourceRow) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { state } = entry
  const data = state.status === 'sampled' ? state.data : null
  const title = data
    ? entry.name
      ? `${entry.name} · ${platformName(data.machine.platform, t)}`
      : t('rightSidebar.resources.thisMachine', 'This {{platform}} ({{hostname}})', {
          platform: platformName(data.machine.platform, t),
          hostname: data.machine.hostname.replace(/\.local$/, '')
        })
    : (entry.name ?? t('rightSidebar.resources.thisMachineLoading', 'This machine'))
  // Activity is judged at the sample's own time, so a render never reads the clock.
  const now = data?.collectedAt ?? 0
  const rows = data
    ? data.rows.filter((row) => !activeOnly || isRowActive(row, now) || row.kind === 'other-agents')
    : []
  // Fork (FORK.md §23): this machine's sessions see each other's status; a row can be kept apart.
  const peers = useSessionPeersSettings(entry.target, data !== null)
  return (
    <section className="border-b border-border/60 px-3 py-2">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="truncate text-xs font-semibold text-foreground" title={title}>
          {title}
        </h3>
        {data && (
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {t('rightSidebar.resources.hostUsed', '{{used}} of {{total}} used', {
              used: formatMemory(data.host.usedMemory),
              total: formatMemory(data.host.totalMemory)
            })}
          </span>
        )}
      </header>
      {data && (
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              'h-full rounded-full',
              data.host.memoryUsagePercent >= 85 ? 'bg-status-warning' : 'bg-primary/70'
            )}
            style={{ width: `${Math.min(100, Math.max(0, data.host.memoryUsagePercent))}%` }}
          />
        </div>
      )}
      {peers.state.supported && (
        <label
          className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"
          title={t(
            'rightSidebar.resources.connectSessionsHint',
            'Each agent session on this machine gets a short note of what the other live sessions (here and on paired machines) are doing, with your next message. Its own task still comes first.'
          )}
        >
          <Switch size="compact" checked={peers.state.enabled} onCheckedChange={peers.setEnabled} />
          {t('rightSidebar.resources.connectSessions', 'Connect sessions')}
        </label>
      )}
      {state.status === 'loading' && (
        <p className="py-2 text-xs text-muted-foreground">
          {t('rightSidebar.resources.loading', 'Reading…')}
        </p>
      )}
      {state.status === 'unreachable' && (
        <p className="py-2 text-xs text-muted-foreground">
          {t('rightSidebar.resources.unreachable', "Can't reach this machine right now.")}
        </p>
      )}
      {state.status === 'update-required' && (
        <p className="py-2 text-xs text-muted-foreground">
          {t(
            'rightSidebar.resources.updateRequired',
            'Update Orca on this machine to see its sessions.'
          )}
        </p>
      )}
      {data && (
        <ul className="mt-2 flex flex-col">
          <li className="flex items-center gap-2 py-1 text-xs">
            <Cpu aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {t('rightSidebar.resources.orcaApp', 'Orca app')}
            </span>
            <span className="w-12 text-right tabular-nums text-muted-foreground">
              {formatCpu(data.orcaApp.cpu)}
            </span>
            <span className="w-16 text-right tabular-nums">
              {formatMemory(data.orcaApp.memory)}
            </span>
            <span className="w-6 shrink-0" />
          </li>
          {rows.length === 0 && (
            <li className="py-1 text-xs text-muted-foreground">
              {activeOnly
                ? t('rightSidebar.resources.noneActive', 'Nothing is working right now.')
                : t('rightSidebar.resources.none', 'No terminals or chats are running.')}
            </li>
          )}
          {rows.map((row) => {
            const active = isRowActive(row, now)
            const rowKey = `${entry.key}:${row.kind}:${row.id}`
            const busy = pending.has(rowKey)
            const where = [row.project, row.workspace].filter(Boolean).join(' › ')
            const openable = canOpenRow(row)
            return (
              <li
                key={rowKey}
                role={openable ? 'button' : undefined}
                tabIndex={openable ? 0 : undefined}
                title={
                  openable
                    ? t('rightSidebar.resources.open', 'Open {{name}}', { name: row.title })
                    : undefined
                }
                onClick={openable ? () => openRow(row, entry.target) : undefined}
                onKeyDown={
                  openable
                    ? (event) => {
                        if (
                          event.target === event.currentTarget &&
                          (event.key === 'Enter' || event.key === ' ')
                        ) {
                          event.preventDefault()
                          openRow(row, entry.target)
                        }
                      }
                    : undefined
                }
                className={cn(
                  'group -mx-1 flex items-center gap-2 rounded-md px-1 py-1 text-xs',
                  openable &&
                    'cursor-pointer hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
                )}
              >
                <RowIcon row={row} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      aria-label={
                        active
                          ? t('rightSidebar.resources.active', 'Working')
                          : t('rightSidebar.resources.idle', 'Idle')
                      }
                      className={cn(
                        'size-1.5 shrink-0 rounded-full',
                        active ? 'bg-status-success' : 'bg-muted-foreground/40'
                      )}
                    />
                    <span className="truncate text-foreground" title={row.title}>
                      {row.title}
                    </span>
                  </div>
                  {(where || row.agent) && (
                    <div className="truncate pl-3 text-[11px] text-muted-foreground">
                      {[where, row.kind === 'terminal' ? row.agent : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                  {stillWorking.has(rowKey) && (
                    <div className="flex items-center gap-1 pl-3 text-[11px] text-status-warning-text">
                      {t('rightSidebar.resources.stillWorking', 'Still working.')}
                      <Button
                        variant="ghost"
                        size="inline"
                        onClick={(event) => {
                          event.stopPropagation()
                          onForceStop(entry, row)
                        }}
                      >
                        {t('rightSidebar.resources.forceStop', 'Stop it now')}
                      </Button>
                    </div>
                  )}
                </div>
                {peers.state.enabled && row.kind === 'terminal' && row.handle ? (
                  <PeerToggle
                    muted={peers.state.muted.has(row.handle)}
                    name={row.title}
                    onToggle={(mute) => row.handle && peers.setMuted(row.handle, mute)}
                  />
                ) : null}
                <span className="w-12 text-right tabular-nums text-muted-foreground">
                  {formatCpu(row.cpu)}
                </span>
                <span className="w-16 text-right tabular-nums">{formatMemory(row.memory)}</span>
                <span className="flex w-6 shrink-0 justify-end">
                  {busy ? (
                    <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : canCloseRow(row, entry.target) ? (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('rightSidebar.resources.close', 'Close {{name}}', {
                        name: row.title
                      })}
                      onClick={(event) => {
                        event.stopPropagation()
                        onClose(entry, row, active)
                      }}
                    >
                      <X />
                    </Button>
                  ) : null}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
