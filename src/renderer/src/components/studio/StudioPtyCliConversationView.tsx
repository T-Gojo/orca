import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal as HeadlessTerminal } from '@xterm/headless'
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Plus,
  Shield,
  Square,
  SquareTerminal
} from 'lucide-react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { readTerminalContextText } from '@/lib/agent-session/context/terminal-context-text'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { StudioAccountPicker } from './StudioAccountPicker'
import { StudioModelPicker } from './StudioModelPicker'
import { StudioSlashCommandPopover } from './StudioSlashCommandPopover'
import {
  readCachedPtyConversation,
  writeCachedPtyConversation,
  type StudioPtyBridgeTurn
} from './studio-pty-transcript-cache'
import { toggleStudioDrawer, updateStudioUiState, useStudioUiSelector } from './studio-ui-store'
import { useStudioSlashComposer } from './use-studio-slash-composer'

// Fork: clean Antigravity-styled conversation bridge for TUI-only official CLIs (e.g. aider, openclaw).
// Uses @xterm/headless + readTerminalContextText so 2D cursor redraws, spinners, and box dialogs never garble.

const VIRTUAL_SCREEN_COLS = 100
const VIRTUAL_SCREEN_ROWS = 36
const VIRTUAL_SCROLLBACK_ROWS = 600
const MAX_CACHED_OUTPUT_CHARS = 32_000

const QUICK_TUI_KEYS: readonly {
  id: string
  sequence: string
  kind: 'enter' | 'esc' | 'literal'
}[] = [
  { id: 'Enter', sequence: '\r', kind: 'enter' },
  { id: '1', sequence: '1\r', kind: 'literal' },
  { id: '2', sequence: '2\r', kind: 'literal' },
  { id: 'y', sequence: 'y\r', kind: 'literal' },
  { id: 'n', sequence: 'n\r', kind: 'literal' },
  { id: 'Esc', sequence: '\x1b', kind: 'esc' }
]

function createVirtualScreen(): HeadlessTerminal {
  return new HeadlessTerminal({
    cols: VIRTUAL_SCREEN_COLS,
    rows: VIRTUAL_SCREEN_ROWS,
    scrollback: VIRTUAL_SCROLLBACK_ROWS,
    allowProposedApi: true
  })
}

export function StudioPtyCliConversationView(props: {
  ptyId: string | null
  agent: TuiAgent
  tabTitle: string
}): React.JSX.Element {
  const t = useTranslate()
  const permission = useStudioUiSelector((s) => s.draftPermission)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const [turns, setTurns] = useState<StudioPtyBridgeTurn[]>(
    () => readCachedPtyConversation(props.ptyId).turns
  )
  const [liveOutput, setLiveOutput] = useState(
    () => readCachedPtyConversation(props.ptyId).liveOutput
  )
  const [traceExpanded, setTraceExpanded] = useState(true)
  const [draft, setDraft] = useState('')
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const emulatorRef = useRef<HeadlessTerminal | null>(null)
  const agentLabel = getAgentLabel(props.agent)

  useEffect(() => {
    writeCachedPtyConversation(props.ptyId, { turns, liveOutput })
  }, [liveOutput, props.ptyId, turns])

  useEffect(() => {
    const ptyId = props.ptyId
    if (!ptyId) {
      return
    }
    const emulator = createVirtualScreen()
    emulatorRef.current = emulator

    const unsubscribe = window.api.pty.onData((payload) => {
      if (payload.id !== ptyId || !payload.data) {
        return
      }
      emulator.write(payload.data, () => {
        if (emulatorRef.current !== emulator) {
          return
        }
        const projected = readTerminalContextText(emulator).trim()
        if (!projected) {
          return
        }
        setLiveOutput(
          projected.length > MAX_CACHED_OUTPUT_CHARS
            ? projected.slice(-MAX_CACHED_OUTPUT_CHARS)
            : projected
        )
      })
    })

    return () => {
      unsubscribe()
      if (emulatorRef.current === emulator) {
        emulatorRef.current = null
      }
      emulator.dispose()
    }
  }, [props.ptyId])

  useEffect(() => {
    const node = scrollRef.current
    if (node) {
      node.scrollTop = node.scrollHeight
    }
  }, [turns.length, liveOutput])

  const sendRawKeyToPty = useCallback(
    (sequence: string) => {
      if (!props.ptyId) {
        return
      }
      window.api.pty.write(props.ptyId, sequence, 'driving')
    },
    [props.ptyId]
  )

  const sendTextToPty = useCallback(
    (rawText: string) => {
      const text = rawText.trim()
      if (!text || !props.ptyId) {
        return
      }
      setTurns((prev) => [
        ...prev,
        ...(liveOutput.trim()
          ? [
              {
                id: `asst-${Date.now()}`,
                role: 'assistant' as const,
                text: liveOutput.trim(),
                createdAt: Date.now()
              }
            ]
          : []),
        { id: `user-${Date.now()}`, role: 'user' as const, text, createdAt: Date.now() }
      ])
      emulatorRef.current?.reset()
      setLiveOutput('')
      setDraft('')
      window.api.pty.write(props.ptyId, `${text}\r`, 'driving')
    },
    [liveOutput, props.ptyId]
  )

  const slash = useStudioSlashComposer({
    agent: props.agent,
    draft,
    setDraft,
    worktreeId: activeWorktreeId,
    stageWithoutSession: false,
    onSubmitPrompt: sendTextToPty
  })

  const interruptCli = useCallback(() => {
    if (props.ptyId) {
      window.api.pty.write(props.ptyId, '\x03', 'driving')
    }
  }, [props.ptyId])

  const permissionLabel =
    permission === 'turbo'
      ? t('studio.permission.turbo', 'Turbo')
      : permission === 'auto'
        ? t('studio.permission.auto', 'Auto')
        : t('studio.permission.ask', 'Ask')

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-studio-canvas text-foreground">
      <div ref={scrollRef} className="scrollbar-sleek flex-1 overflow-y-auto px-6 pt-8 pb-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {turns.length === 0 && !liveOutput.trim() ? (
            <div className="flex flex-col gap-2 py-8 text-sm text-muted-foreground">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <AgentIcon agent={props.agent} size={16} />
                <span>
                  {t('studio.bridge.connectedTitle', '{{agent}} official CLI connected', {
                    agent: agentLabel
                  })}
                </span>
              </div>
              <p>
                {t(
                  'studio.bridge.connectedHint',
                  'Send a message below to drive the official CLI directly, or open Terminal in Overview for full interactive TUI control.'
                )}
              </p>
            </div>
          ) : null}

          {turns.map((turn) =>
            turn.role === 'user' ? (
              <div key={turn.id} className="flex flex-col items-end gap-1.5">
                <div className="max-w-[82%] rounded-2xl border border-studio-user-bubble-border bg-studio-user-bubble px-4 py-3 text-sm whitespace-pre-wrap text-foreground">
                  {turn.text}
                </div>
              </div>
            ) : (
              <div key={turn.id} className="flex flex-col gap-2">
                <pre className="overflow-x-auto font-sans text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                  {turn.text}
                </pre>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('studio.bridge.copyReply', 'Copy output')}
                    onClick={() => void navigator.clipboard?.writeText(turn.text)}
                  >
                    <Copy className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              </div>
            )
          )}

          {liveOutput.trim() ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setTraceExpanded((v) => !v)}
                  className="flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  <span>{t('studio.bridge.liveOutput', 'Official CLI live stream')}</span>
                  {traceExpanded ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
                {traceExpanded && props.ptyId ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-xs text-muted-foreground">
                      {t('studio.bridge.quickKeys', 'Send key:')}
                    </span>
                    {QUICK_TUI_KEYS.map((item) => (
                      <Button
                        key={item.id}
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => sendRawKeyToPty(item.sequence)}
                      >
                        {item.kind === 'enter'
                          ? t('studio.bridge.keyEnter', 'Enter')
                          : item.kind === 'esc'
                            ? t('studio.bridge.keyEsc', 'Esc')
                            : item.id}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
              {traceExpanded ? (
                <pre className="overflow-x-auto rounded-xl border border-studio-card-border bg-studio-card/70 p-3.5 font-mono text-xs leading-relaxed whitespace-pre text-foreground">
                  {liveOutput.trim()}
                </pre>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="shrink-0 px-6 pb-5">
        <div className="relative mx-auto w-full max-w-3xl rounded-2xl border border-studio-composer-border bg-studio-composer p-3 shadow-xs">
          <StudioSlashCommandPopover {...slash.popoverProps} />
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={slash.onKeyDown}
            placeholder={t(
              'studio.composer.messageAgentSlash',
              'Message {{agent}}, or type / for CLI commands…',
              {
                agent: agentLabel
              }
            )}
            className="w-full resize-none bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.bridge.openTerminal', 'Open raw CLI terminal')}
                onClick={() => toggleStudioDrawer('terminal')}
              >
                <Plus className="size-4 text-muted-foreground" />
              </Button>
              <div className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground">
                <AgentIcon agent={props.agent} size={14} />
                <span>{agentLabel}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => toggleStudioDrawer('terminal')}
              >
                <SquareTerminal className="size-3.5" />
                <span>{t('studio.overview.terminal', 'Terminal')}</span>
              </Button>

              <StudioModelPicker agent={props.agent} worktreeId={activeWorktreeId} />
              <StudioAccountPicker agent={props.agent} mode="active-session" />
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="xs">
                    <Shield className="size-3.5 text-muted-foreground" />
                    <span>{permissionLabel}</span>
                    <ChevronDown className="size-3 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup
                    value={permission}
                    onValueChange={(val) => {
                      if (val === 'ask' || val === 'auto' || val === 'turbo') {
                        updateStudioUiState({ draftPermission: val })
                      }
                    }}
                  >
                    <DropdownMenuRadioItem value="turbo">
                      {t('studio.permission.turbo', 'Turbo')}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="auto">
                      {t('studio.permission.auto', 'Auto')}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="ask">
                      {t('studio.permission.ask', 'Ask')}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.bridge.interrupt', 'Interrupt CLI')}
                onClick={interruptCli}
              >
                <Square className="size-3.5 text-muted-foreground" />
              </Button>

              <button
                type="button"
                disabled={!draft.trim() || !props.ptyId}
                onClick={slash.submitDraft}
                aria-label={t('studio.composer.send', 'Send message')}
                className="flex size-7 items-center justify-center rounded-full bg-studio-send-accent text-studio-send-foreground transition-colors hover:bg-studio-send-accent-hover disabled:opacity-40"
              >
                <ArrowRight className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
