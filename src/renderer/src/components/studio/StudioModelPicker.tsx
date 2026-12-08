import React, { useMemo, useState } from 'react'
import { Check, ChevronDown, Cpu, Loader2, Search } from 'lucide-react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { setStudioDraftModel } from './studio-ui-store'
import { useStudioCliModels } from './use-studio-cli-models'

// Fork: pre-prompt specific model & reasoning-effort picker across all official CLIs (Antigravity, Claude, Codex, Kiro, Vibe, etc.).

export function StudioModelPicker(props: {
  agent: TuiAgent
  worktreeId: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const { models, selectedModel, selectedModelId, selectedEffort, loading } = useStudioCliModels(
    props.agent,
    props.worktreeId
  )

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return models
    }
    return models.filter((m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
  }, [models, query])

  if (models.length === 0 && !loading) {
    return null
  }

  const effortLabel =
    selectedEffort && selectedModel?.efforts
      ? (selectedModel.efforts.find((e) => e.value === selectedEffort)?.label ?? selectedEffort)
      : null

  const pillLabel = selectedModel
    ? effortLabel
      ? `${selectedModel.label} ${effortLabel}`
      : selectedModel.label
    : t('studio.modelPicker.loading', 'Loading models…')

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-14 max-w-40 shrink"
          data-studio-model-picker="true"
          title={pillLabel}
          aria-label={t('studio.modelPicker.ariaLabel', 'Select model: {{model}}', {
            model: pillLabel
          })}
        >
          {loading && !selectedModel ? (
            <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />
          ) : (
            <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 truncate text-foreground/90">{pillLabel}</span>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-72">
        {models.length > 5 ? (
          <div className="mb-2 flex items-center gap-1.5 rounded-md border border-border bg-input/40 px-2 py-1">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('studio.modelPicker.search', 'Filter available models…')}
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
        ) : null}

        <div className="scrollbar-sleek max-h-60 overflow-y-auto">
          {filteredModels.map((model) => {
            const isSelected = model.id === selectedModelId
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => {
                  const nextEffort =
                    selectedEffort && model.efforts?.some((e) => e.value === selectedEffort)
                      ? selectedEffort
                      : (model.defaultEffort ?? model.efforts?.[0]?.value ?? null)
                  setStudioDraftModel(props.agent, model.id, nextEffort)
                  if (!model.efforts || model.efforts.length === 0) {
                    setOpen(false)
                  }
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-foreground">{model.label}</span>
                  {model.id !== model.label ? (
                    <span className="truncate font-mono text-3xs text-muted-foreground">
                      {model.id}
                    </span>
                  ) : null}
                </span>
                {isSelected ? <Check className="size-3.5 shrink-0 text-foreground" /> : null}
              </button>
            )
          })}
        </div>

        {selectedModel?.efforts && selectedModel.efforts.length > 0 ? (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
            <span className="text-2xs text-muted-foreground">
              {t('studio.modelPicker.effort', 'Effort')}
            </span>
            <div className="flex items-center gap-1">
              {selectedModel.efforts.map((effort) => {
                const active = effort.value === selectedEffort
                return (
                  <button
                    key={effort.value}
                    type="button"
                    onClick={() => {
                      setStudioDraftModel(props.agent, selectedModel.id, effort.value)
                      setOpen(false)
                    }}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-2xs transition-colors',
                      active
                        ? 'bg-secondary font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                    )}
                  >
                    {effort.label}
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
