import React, { useMemo } from 'react'
import { Package, Terminal } from 'lucide-react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import {
  getStudioCliSlashCommands,
  isStudioInterceptedSlashAction,
  type StudioCliSlashEntry
} from '../../../../shared/studio/studio-cli-slash-catalog'
import { useNativeChatSkills } from '@/components/native-chat/composer/pickers/use-native-chat-skills'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

// Fork: `/` slash-command and skill suggestion menu for StudioNewConversationStage & StudioPtyCliConversationView.

export type StudioSlashMenuOption =
  | {
      kind: 'command'
      id: string
      name: string
      description: string
      argumentHint?: string
      entry: StudioCliSlashEntry
    }
  | {
      kind: 'skill'
      id: string
      name: string
      description?: string
      sourceKind?: string
    }

export function extractLeadingSlashQuery(draft: string): string | null {
  const match = /^\/([a-zA-Z0-9:_-]*)$/.exec(draft)
  return match ? (match[1] ?? '').toLowerCase() : null
}

export function useStudioSlashMenuOptions(args: {
  agent: TuiAgent
  draft: string
  worktreeId: string | null
  dismissedForDraft: string | null
}): {
  open: boolean
  query: string
  options: StudioSlashMenuOption[]
  skillsLoading: boolean
} {
  const query = extractLeadingSlashQuery(args.draft)
  const open = query !== null && args.dismissedForDraft !== args.draft
  const discovery = useNativeChatSkills(args.agent, '', open, args.worktreeId ?? undefined)

  const options = useMemo((): StudioSlashMenuOption[] => {
    if (!open || query === null) {
      return []
    }
    const catalog = getStudioCliSlashCommands(args.agent)
    const commandMatches: StudioSlashMenuOption[] = catalog
      .filter(
        (entry) =>
          query === '' ||
          entry.name.toLowerCase().startsWith(query) ||
          entry.aliases?.some((alias) => alias.toLowerCase().startsWith(query))
      )
      .map((entry) => ({
        kind: 'command',
        id: `cmd:${entry.name}`,
        name: entry.name,
        description: entry.description,
        ...(entry.argumentHint ? { argumentHint: entry.argumentHint } : {}),
        entry
      }))

    const commandNames = new Set(catalog.map((c) => c.name.toLowerCase()))
    const skillMatches: StudioSlashMenuOption[] = discovery.skills
      .filter(
        (skill) =>
          !commandNames.has(skill.name.toLowerCase()) &&
          (query === '' || skill.name.toLowerCase().includes(query))
      )
      .slice(0, 40)
      .map((skill) => ({
        kind: 'skill',
        id: `skill:${skill.name}`,
        name: skill.name,
        ...(skill.description ? { description: skill.description } : {}),
        sourceKind: skill.sourceKind
      }))

    return [...commandMatches, ...skillMatches]
  }, [args.agent, discovery.skills, open, query])

  return {
    open,
    query: query ?? '',
    options,
    skillsLoading: open && discovery.status === 'loading'
  }
}

export function StudioSlashCommandPopover(props: {
  open: boolean
  options: readonly StudioSlashMenuOption[]
  activeIndex: number
  skillsLoading: boolean
  onHoverIndex: (index: number) => void
  onPick: (option: StudioSlashMenuOption) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!props.open) {
    return null
  }

  const commandOptions = props.options.filter(
    (opt): opt is Extract<StudioSlashMenuOption, { kind: 'command' }> => opt.kind === 'command'
  )
  const skillOptions = props.options.filter(
    (opt): opt is Extract<StudioSlashMenuOption, { kind: 'skill' }> => opt.kind === 'skill'
  )

  let runningIdx = 0

  return (
    <div
      role="listbox"
      data-studio-slash-menu="true"
      aria-label={t('studio.slashMenu.ariaLabel', 'CLI slash commands and skills')}
      className="scrollbar-sleek absolute inset-x-0 bottom-full z-40 mb-2 max-h-72 overflow-y-auto rounded-xl border border-studio-card-border bg-popover p-1.5 text-popover-foreground shadow-floating"
    >
      {commandOptions.length > 0 ? (
        <div className="px-2 pt-1 pb-0.5 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('studio.slashMenu.commandsHeading', 'CLI Commands')}
        </div>
      ) : null}

      {commandOptions.map((item) => {
        const idx = runningIdx++
        const selected = idx === props.activeIndex
        const immediate = isStudioInterceptedSlashAction(item.entry.actionKind)
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={selected}
            onMouseDown={(e) => {
              e.preventDefault()
              props.onPick(item)
            }}
            onMouseEnter={() => props.onHoverIndex(idx)}
            className={cn(
              'flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
              selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
            )}
          >
            <span className="flex min-w-0 flex-1 items-start gap-2">
              <Terminal className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-1.5">
                  <span className="font-mono font-medium text-foreground">{`/${item.name}`}</span>
                  {item.argumentHint ? (
                    <span className="font-mono text-2xs text-muted-foreground">
                      {item.argumentHint}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-2xs text-muted-foreground">
                  {item.description}
                </span>
              </span>
            </span>
            <span className="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-3xs text-muted-foreground">
              {immediate
                ? t('studio.slashMenu.badgeInstant', 'Instant')
                : t('studio.slashMenu.badgeAgent', 'CLI')}
            </span>
          </button>
        )
      })}

      {skillOptions.length > 0 || props.skillsLoading ? (
        <div className="mt-1 px-2 pt-1 pb-0.5 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t('studio.slashMenu.skillsHeading', 'Skills')}
        </div>
      ) : null}

      {skillOptions.map((item) => {
        const idx = runningIdx++
        const selected = idx === props.activeIndex
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={selected}
            onMouseDown={(e) => {
              e.preventDefault()
              props.onPick(item)
            }}
            onMouseEnter={() => props.onHoverIndex(idx)}
            className={cn(
              'flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
              selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
            )}
          >
            <span className="flex min-w-0 flex-1 items-start gap-2">
              <Package className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="font-mono font-medium text-foreground">{`/${item.name}`}</span>
                {item.description ? (
                  <span className="block truncate text-2xs text-muted-foreground">
                    {item.description}
                  </span>
                ) : null}
              </span>
            </span>
            <span className="shrink-0 text-3xs text-muted-foreground">
              {t('studio.slashMenu.badgeSkill', 'Skill')}
            </span>
          </button>
        )
      })}

      {props.options.length === 0 && !props.skillsLoading ? (
        <div className="px-2.5 py-2 text-xs text-muted-foreground">
          {t('studio.slashMenu.noMatches', 'No matching CLI slash commands or skills')}
        </div>
      ) : null}
    </div>
  )
}
