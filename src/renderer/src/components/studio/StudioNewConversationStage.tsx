import React, { useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Folder,
  Mic,
  Plus,
  Search,
  Shield,
  Sparkles,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { useDetectedAgents } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  isStructuredChatCli,
  launchStudioCliConversation,
  resolveDefaultStudioWorktreeId
} from './studio-cli-launch'
import { StudioModelPicker } from './StudioModelPicker'
import { StudioSlashCommandPopover } from './StudioSlashCommandPopover'
import { updateStudioUiState, useStudioUiSelector } from './studio-ui-store'
import { useStudioSlashComposer } from './use-studio-slash-composer'

// Fork: Antigravity-styled New Conversation stage with universal official-CLI & autonomy picker.

export function StudioNewConversationStage(): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStore((s) => s.repos)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const draftAgent = useStudioUiSelector((s) => s.draftAgent)
  const draftPermission = useStudioUiSelector((s) => s.draftPermission)
  const draftTargetWorktreeId = useStudioUiSelector((s) => s.draftTargetWorktreeId)

  const [prompt, setPrompt] = useState('')
  const [cliPickerOpen, setCliPickerOpen] = useState(false)
  const [cliQuery, setCliQuery] = useState('')
  const [attachedFiles, setAttachedFiles] = useState<string[]>([])

  const detected = useDetectedAgents(null, 'enabled')
  const detectedSet = useMemo(() => new Set(detected.detectedIds ?? []), [detected.detectedIds])
  const catalog = useMemo(() => getAgentCatalog(), [])

  const targetWorktreeId =
    draftTargetWorktreeId ?? activeWorktreeId ?? resolveDefaultStudioWorktreeId()
  const targetRepo = useMemo(() => {
    if (!targetWorktreeId) {
      return repos[0] ?? null
    }
    return repos.find((r) => targetWorktreeId.startsWith(`${r.id}::`)) ?? repos[0] ?? null
  }, [repos, targetWorktreeId])

  const filteredAgents = useMemo(() => {
    const q = cliQuery.trim().toLowerCase()
    const matches = catalog.filter(
      (entry) =>
        !q ||
        entry.label.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.cmd.toLowerCase().includes(q)
    )
    return matches.toSorted((a, b) => {
      const aDet = detectedSet.has(a.id) ? 0 : 1
      const bDet = detectedSet.has(b.id) ? 0 : 1
      if (aDet !== bDet) {
        return aDet - bDet
      }
      const aStruct = isStructuredChatCli(a.id) ? 0 : 1
      const bStruct = isStructuredChatCli(b.id) ? 0 : 1
      return aStruct !== bStruct ? aStruct - bStruct : a.label.localeCompare(b.label)
    })
  }, [catalog, cliQuery, detectedSet])

  const selectedEntry = catalog.find((entry) => entry.id === draftAgent) ?? catalog[0]
  const permissionLabel =
    draftPermission === 'turbo'
      ? t('studio.permission.turbo', 'Turbo')
      : draftPermission === 'auto'
        ? t('studio.permission.auto', 'Auto')
        : t('studio.permission.ask', 'Ask')

  const handlePickAttachment = async (): Promise<void> => {
    const picked = await window.api.shell.pickAttachments().catch(() => [])
    if (Array.isArray(picked) && picked.length > 0) {
      setAttachedFiles((prev) => [...new Set([...prev, ...picked])])
    }
  }

  const handleSubmitPrompt = (text: string): void => {
    if (!text.trim() && attachedFiles.length === 0) {
      return
    }
    const launched = launchStudioCliConversation({
      agent: draftAgent,
      prompt: text,
      worktreeId: targetWorktreeId,
      permission: draftPermission,
      attachedFiles
    })
    if (launched) {
      setPrompt('')
      setAttachedFiles([])
    }
  }

  const slash = useStudioSlashComposer({
    agent: draftAgent,
    draft: prompt,
    setDraft: setPrompt,
    worktreeId: targetWorktreeId,
    stageWithoutSession: true,
    onSubmitPrompt: handleSubmitPrompt
  })

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col justify-between bg-studio-canvas text-foreground">
      <div className="flex flex-1 flex-col items-center justify-center px-6">
        <div className="flex max-w-xl flex-col items-center gap-3 text-center">
          <div className="flex size-10 items-center justify-center rounded-2xl border border-studio-card-border bg-studio-card">
            <AgentIcon agent={draftAgent} size={20} />
          </div>
          <h2 className="text-base font-medium text-foreground">
            {t('studio.newConversation.heading', 'Start a conversation with {{agent}}', {
              agent: selectedEntry?.label ?? draftAgent
            })}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              'studio.newConversation.subheading',
              'Runs the official CLI under the hood with unified review, files, subagents, and background tasks.'
            )}
          </p>
          {repos.length === 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => useAppStore.getState().openModal('add-repo')}
            >
              <Folder className="size-4" />
              <span>{t('studio.newConversation.openProject', 'Open a Project Folder')}</span>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="shrink-0 px-6 pb-5">
        <div className="relative mx-auto w-full max-w-3xl rounded-2xl border border-studio-composer-border bg-studio-composer p-3.5 shadow-xs">
          <StudioSlashCommandPopover {...slash.popoverProps} />
          {attachedFiles.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {attachedFiles.map((filePath) => (
                <span
                  key={filePath}
                  className="flex items-center gap-1 rounded-md border border-studio-card-border bg-studio-card px-2 py-0.5 font-mono text-2xs text-muted-foreground"
                >
                  <span className="max-w-48 truncate">{filePath.split(/[\\/]/).pop()}</span>
                  <button
                    type="button"
                    aria-label={t('studio.composer.removeAttachment', 'Remove attachment')}
                    onClick={() => setAttachedFiles((prev) => prev.filter((p) => p !== filePath))}
                  >
                    <X className="size-3 hover:text-foreground" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <textarea
            rows={3}
            autoFocus
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={slash.onKeyDown}
            placeholder={t(
              'studio.newConversation.slashPlaceholder',
              'Ask anything, or type / for CLI commands and skills…'
            )}
            className="w-full resize-none bg-transparent px-1 py-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('studio.composer.attach', 'Attach files')}
                onClick={() => void handlePickAttachment()}
              >
                <Plus className="size-4 text-muted-foreground" />
              </Button>

              <Popover open={cliPickerOpen} onOpenChange={setCliPickerOpen}>
                <PopoverTrigger asChild>
                  <Button type="button" variant="ghost" size="xs">
                    <Sparkles className="size-3.5 text-studio-send-accent" />
                    <AgentIcon agent={draftAgent} size={13} />
                    <span className="font-medium text-foreground">
                      {selectedEntry?.label ?? draftAgent}
                    </span>
                    <ChevronDown className="size-3 text-muted-foreground" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72">
                  <div className="mb-2 flex items-center gap-1.5 rounded-md border border-border bg-input/40 px-2 py-1">
                    <Search className="size-3.5 text-muted-foreground" />
                    <input
                      value={cliQuery}
                      onChange={(e) => setCliQuery(e.target.value)}
                      placeholder={t('studio.cliPicker.search', 'Search all official CLIs…')}
                      className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                  </div>
                  <div className="scrollbar-sleek max-h-64 overflow-y-auto">
                    {filteredAgents.map((entry) => {
                      const isDetected = detectedSet.has(entry.id)
                      const isSelected = entry.id === draftAgent
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => {
                            updateStudioUiState({ draftAgent: entry.id })
                            setCliPickerOpen(false)
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <AgentIcon agent={entry.id} size={14} />
                            <span className="truncate font-medium text-foreground">
                              {entry.label}
                            </span>
                            <span className="font-mono text-3xs text-muted-foreground">
                              {entry.cmd}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {isDetected ? (
                              <span className="rounded-full bg-secondary px-1.5 py-0.5 text-3xs text-muted-foreground">
                                {t('studio.cliPicker.installed', 'Installed')}
                              </span>
                            ) : null}
                            {isSelected ? <Check className="size-3.5 text-foreground" /> : null}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </PopoverContent>
              </Popover>

              <StudioModelPicker agent={draftAgent} worktreeId={targetWorktreeId} />

              {repos.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost-muted" size="xs">
                      <Folder className="size-3.5" />
                      <span className="max-w-36 truncate">
                        {targetRepo?.displayName ?? t('studio.project.select', 'Project')}
                      </span>
                      <ChevronDown className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuRadioGroup
                      value={targetRepo?.id ?? ''}
                      onValueChange={(repoId) => {
                        const firstWt = selectWorktreesByRepo(useAppStore.getState())[repoId]?.[0]
                        if (firstWt) {
                          updateStudioUiState({ draftTargetWorktreeId: firstWt.id })
                        }
                      }}
                    >
                      {repos.map((repo) => (
                        <DropdownMenuRadioItem key={repo.id} value={repo.id}>
                          {repo.displayName}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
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
                    value={draftPermission}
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
                aria-label={t('studio.composer.voice', 'Voice dictation')}
                onClick={() => useAppStore.getState().setActiveView('settings')}
              >
                <Mic className="size-3.5 text-muted-foreground" />
              </Button>

              <button
                type="button"
                disabled={!prompt.trim() && attachedFiles.length === 0}
                onClick={slash.submitDraft}
                aria-label={t('studio.composer.startConversation', 'Start conversation')}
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
