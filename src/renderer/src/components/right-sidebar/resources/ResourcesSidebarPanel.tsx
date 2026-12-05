import React, { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { MachineResourceRow } from '../../../../../shared/diagnostics/machine-resources-types'
import { closeRow, forceStopChat } from './machine-resource-actions'
import { MachineResourcesSection } from './MachineResourcesSection'
import { useMachineResources, type MachineEntry } from './use-machine-resources'
import { useBoundedHostRows } from '../../host-picker/use-bounded-host-rows'

const THIS_MACHINE = new Set(['local'])

// Fork (FORK.md §19): RAM per machine (this one and each paired one), with what holds it and Close.

type CloseRequest = { entry: MachineEntry; row: MachineResourceRow }

function rowKeyOf(entry: MachineEntry, row: MachineResourceRow): string {
  return `${entry.key}:${row.kind}:${row.id}`
}

export default function ResourcesSidebarPanel(): React.JSX.Element {
  const t = useTranslate()
  const { machines, refresh } = useMachineResources(true)
  const bounded = useBoundedHostRows(machines, THIS_MACHINE)
  const [activeOnly, setActiveOnly] = useState(false)
  const [confirm, setConfirm] = useState<CloseRequest | null>(null)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  // Chats released at this sample time; a later sample that still lists one means it kept working.
  const [released, setReleased] = useState<ReadonlyMap<string, number>>(new Map())
  const [error, setError] = useState<string | null>(null)

  const stillWorking = new Set<string>()
  for (const entry of machines) {
    if (entry.state.status !== 'sampled') {
      continue
    }
    for (const row of entry.state.data.rows) {
      const key = rowKeyOf(entry, row)
      const at = released.get(key)
      if (at !== undefined && entry.state.data.collectedAt > at + 4_000) {
        stillWorking.add(key)
      }
    }
  }

  // Forget releases whose chat is gone, so a reopened chat starts clean.
  useEffect(() => {
    if (released.size === 0) {
      return
    }
    const live = new Set<string>()
    for (const entry of machines) {
      if (entry.state.status === 'sampled') {
        for (const row of entry.state.data.rows) {
          live.add(rowKeyOf(entry, row))
        }
      }
    }
    const next = new Map([...released].filter(([key]) => live.has(key)))
    if (next.size !== released.size) {
      setReleased(next)
    }
  }, [machines, released])

  const run = async (request: CloseRequest, action: typeof closeRow): Promise<void> => {
    const key = rowKeyOf(request.entry, request.row)
    setError(null)
    setPending((prev) => new Set(prev).add(key))
    const failed = await action(request.row, request.entry.target).then(
      () => false,
      () => true
    )
    if (failed) {
      setError(
        t('rightSidebar.resources.closeFailed', "Couldn't close {{name}}.", {
          name: request.row.title
        })
      )
    } else if (request.row.kind === 'chat' && action === closeRow) {
      setReleased((prev) => new Map(prev).set(key, Date.now()))
    }
    setPending((prev) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
    refresh()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch size="compact" checked={activeOnly} onCheckedChange={setActiveOnly} />
          {t('rightSidebar.resources.activeOnly', 'Working only')}
        </label>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t('rightSidebar.resources.refresh', 'Refresh')}
          onClick={refresh}
        >
          <RefreshCw />
        </Button>
      </div>
      {error && (
        <p role="alert" className="px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek">
        {bounded.shown.map((entry) => (
          <MachineResourcesSection
            key={entry.key}
            entry={entry}
            activeOnly={activeOnly}
            pending={pending}
            stillWorking={stillWorking}
            onClose={(e, row, active) => {
              if (active) {
                setConfirm({ entry: e, row })
              } else {
                void run({ entry: e, row }, closeRow)
              }
            }}
            onForceStop={(e, row) => void run({ entry: e, row }, forceStopChat)}
          />
        ))}
      </div>
      <Dialog open={confirm !== null} onOpenChange={(next) => !next && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('rightSidebar.resources.confirmTitle', 'Close {{name}}?', {
                name: confirm?.row.title ?? ''
              })}
            </DialogTitle>
            <DialogDescription>
              {confirm?.row.kind === 'chat'
                ? t(
                    'rightSidebar.resources.confirmChat',
                    'This chat is working right now. Its agent stops; the conversation stays and continues on your next message.'
                  )
                : t(
                    'rightSidebar.resources.confirmTerminal',
                    'This terminal is working right now. It and everything running in it will end.'
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              {t('rightSidebar.resources.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const request = confirm
                setConfirm(null)
                if (request) {
                  void run(request, closeRow)
                }
              }}
            >
              {t('rightSidebar.resources.confirmClose', 'Close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
