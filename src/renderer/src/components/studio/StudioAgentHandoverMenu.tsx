import React, { useMemo, useState } from 'react'
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal
} from 'lucide-react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentSessionContinuationContextMode } from '../../../../shared/agent-session/conversation-context/agent-session-continuation'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getAgentCatalog, getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useDetectedAgents } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { isStructuredChatCli, launchStudioCliConversation } from './studio-cli-launch'
import {
  handoverActiveStudioSessionToAgent,
  openActiveStudioHandoverDialog
} from './studio-session-handover'
import { useStudioUiSelector } from './studio-ui-store'

// Fork: interactive header CLI badge enabling 1-click mid-session handover across all 44 official CLIs.

async function executeAgentHandoverSelection(args: {
  agent: TuiAgent
  mode: AgentSessionContinuationContextMode
  setSwitchingTo: (next: TuiAgent | null) => void
  setOpen: (next: boolean) => void
}): Promise<void> {
  args.setSwitchingTo(args.agent)
  try {
    await handoverActiveStudioSessionToAgent(args.agent, args.mode)
    args.setOpen(false)
  } finally {
    args.setSwitchingTo(null)
  }
}

export function StudioAgentHandoverMenu(props: {
  currentAgent: TuiAgent
  worktreeId: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const draftPermission = useStudioUiSelector((s) => s.draftPermission)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<AgentSessionContinuationContextMode>('focused')
  const [switchingTo, setSwitchingTo] = useState<TuiAgent | null>(null)

  const detected = useDetectedAgents(null, 'enabled')
  const detectedSet = useMemo(() => new Set(detected.detectedIds ?? []), [detected.detectedIds])
  const catalog = useMemo(() => getAgentCatalog(), [])

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = catalog.filter(
      (entry) =>
        !q ||
        entry.label.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.cmd.toLowerCase().includes(q)
    )
    return matches.toSorted((a, b) => {
      const aCur = a.id === props.currentAgent ? 0 : 1
      const bCur = b.id === props.currentAgent ? 0 : 1
      if (aCur !== bCur) {
        return aCur - bCur
      }
      const aDet = detectedSet.has(a.id) ? 0 : 1
      const bDet = detectedSet.has(b.id) ? 0 : 1
      if (aDet !== bDet) {
        return aDet - bDet
      }
      const aStruct = isStructuredChatCli(a.id) ? 0 : 1
      const bStruct = isStructuredChatCli(b.id) ? 0 : 1
      return aStruct !== bStruct ? aStruct - bStruct : a.label.localeCompare(b.label)
    })
  }, [catalog, detectedSet, props.currentAgent, query])

  const handleSelectAgent = async (agent: TuiAgent): Promise<void> => {
    if (switchingTo) {
      return
    }
    await executeAgentHandoverSelection({
      agent,
      mode,
      setSwitchingTo,
      setOpen
    })
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-studio-handover-trigger="true"
              aria-label={t(
                'studio.handover.triggerAria',
                'Current CLI: {{agent}}. Click to hand over session to another CLI',
                { agent: getAgentLabel(props.currentAgent) }
              )}
              className="ms-1.5 inline-flex items-center gap-1 rounded-full border border-studio-card-border bg-studio-card px-2 py-0.5 text-3xs text-foreground/90 transition-colors hover:bg-accent"
            >
              <AgentIcon agent={props.currentAgent} size={11} />
              <span>{getAgentLabel(props.currentAgent)}</span>
              <ChevronDown className="size-2.5 text-muted-foreground" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {t('studio.handover.tooltip', 'Hand over & continue this session in another CLI')}
        </TooltipContent>
      </Tooltip>

      <PopoverContent align="start" className="w-80">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <ArrowRightLeft className="size-3.5 text-muted-foreground" />
            <span>{t('studio.handover.heading', 'Continue session in another CLI')}</span>
          </span>
          <div className="flex items-center rounded-md border border-border bg-muted/40 p-0.5 text-3xs">
            <button
              type="button"
              onClick={() => setMode('focused')}
              className={cn(
                'rounded px-1.5 py-0.5 transition-colors',
                mode === 'focused'
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('studio.handover.modeFocused', 'Focused')}
            </button>
            <button
              type="button"
              onClick={() => setMode('full')}
              className={cn(
                'rounded px-1.5 py-0.5 transition-colors',
                mode === 'full'
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('studio.handover.modeFull', 'Full')}
            </button>
          </div>
        </div>

        <div className="mb-2 flex items-center gap-1.5 rounded-md border border-border bg-input/40 px-2 py-1">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(
              'studio.handover.searchPlaceholder',
              'Switch to Claude, Codex, Kiro, Vibe…'
            )}
            className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        <div className="scrollbar-sleek max-h-60 overflow-y-auto">
          {filteredAgents.map((entry) => {
            const isCurrent = entry.id === props.currentAgent
            const isInstalled = detectedSet.has(entry.id)
            const isBusy = switchingTo === entry.id
            return (
              <button
                key={entry.id}
                type="button"
                disabled={switchingTo !== null}
                onClick={() => void handleSelectAgent(entry.id)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent disabled:opacity-50"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <AgentIcon agent={entry.id} size={14} />
                  <span className="truncate font-medium text-foreground">{entry.label}</span>
                  <span className="font-mono text-3xs text-muted-foreground">{entry.cmd}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {isBusy ? (
                    <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                  ) : isCurrent ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-1.5 py-0.5 text-3xs text-foreground">
                      <Check className="size-2.5" />
                      <span>{t('studio.handover.currentBadge', 'Current')}</span>
                    </span>
                  ) : isInstalled ? (
                    <span className="rounded-full bg-secondary px-1.5 py-0.5 text-3xs text-muted-foreground">
                      {t('studio.cliPicker.installed', 'Installed')}
                    </span>
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-border pt-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setOpen(false)
              void openActiveStudioHandoverDialog()
            }}
          >
            <SlidersHorizontal className="size-3" />
            <span>{t('studio.handover.accountOptions', 'Choose account…')}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setOpen(false)
              launchStudioCliConversation({
                agent: props.currentAgent,
                worktreeId: props.worktreeId,
                permission: draftPermission
              })
            }}
          >
            <Plus className="size-3" />
            <span>{t('studio.handover.freshTab', 'Blank chat')}</span>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
