import React, { useMemo, useState } from 'react'
import { Check, ChevronDown, Folder, FolderGit2, FolderPlus, GitBranch, Search } from 'lucide-react'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { resolveStudioHostLabel } from './studio-host-groups'
import { updateStudioUiState } from './studio-ui-store'

// Fork: searchable Studio project & worktree picker matching the CLI and Model pickers.

type ProjectOption = {
  id: string
  repo: Repo
  worktree: Worktree
  isSecondaryWorktree: boolean
  isFolder: boolean
  isLocal: boolean
  hostLabel: string
  branchLabel: string | null
  pathHint: string
  recencyScore: number
}

function formatCompactPathHint(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  if (segments.length <= 2) {
    return normalized
  }
  return `…/${segments.slice(-2).join('/')}`
}

function readUnifiedTabsSnapshot(open: boolean) {
  return open ? useAppStore.getState().unifiedTabsByWorktree : null
}

export function StudioProjectPicker(props: {
  targetWorktreeId: string | null
  targetRepo: Repo | null
}): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStore((s) => s.repos)
  const runtimeEnvironments = useAppStore((s) => s.runtimeEnvironments)
  const sshTargetLabels = useAppStore((s) => s.sshTargetLabels)
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const localHostLabel = translateLocalExecutionHostLabel(undefined, t)

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  const allOptions = useMemo<ProjectOption[]>(() => {
    const tabsByWorktree = readUnifiedTabsSnapshot(open)
    const items: ProjectOption[] = []
    for (const repo of repos) {
      const worktrees = worktreesByRepo[repo.id] ?? []
      if (worktrees.length === 0) {
        continue
      }
      const folder = isFolderRepo(repo)
      let repoLatest = repo.addedAt ?? 0
      if (tabsByWorktree) {
        for (const wt of worktrees) {
          const tabs = tabsByWorktree[wt.id] ?? []
          for (const tab of tabs) {
            const ts = tab.lastFocusedAt ?? tab.createdAt ?? 0
            if (ts > repoLatest) {
              repoLatest = ts
            }
          }
        }
      }
      worktrees.forEach((wt, index) => {
        const hostId = getRepoExecutionHostId(repo)
        const isLocal = hostId === LOCAL_EXECUTION_HOST_ID
        const hostInfo = resolveStudioHostLabel({
          hostId,
          runtimeEnvironments,
          sshTargetLabels,
          localLabel: localHostLabel
        })
        const branch = !folder && wt.branch ? wt.branch.replace(/^refs\/heads\//, '') : null
        items.push({
          id: wt.id,
          repo,
          worktree: wt,
          isSecondaryWorktree: index > 0,
          isFolder: folder,
          isLocal,
          hostLabel: hostInfo.label,
          branchLabel: branch,
          pathHint: formatCompactPathHint(wt.path || repo.path),
          recencyScore: repoLatest - index
        })
      })
    }
    return items.toSorted((a, b) => {
      const aSelected = a.id === props.targetWorktreeId ? 0 : 1
      const bSelected = b.id === props.targetWorktreeId ? 0 : 1
      if (aSelected !== bSelected) {
        return aSelected - bSelected
      }
      if (a.isLocal !== b.isLocal) {
        return a.isLocal ? -1 : 1
      }
      if (a.hostLabel !== b.hostLabel) {
        return a.hostLabel.localeCompare(b.hostLabel)
      }
      if (b.recencyScore !== a.recencyScore) {
        return b.recencyScore - a.recencyScore
      }
      return a.repo.displayName.localeCompare(b.repo.displayName)
    })
  }, [
    localHostLabel,
    open,
    props.targetWorktreeId,
    repos,
    runtimeEnvironments,
    sshTargetLabels,
    worktreesByRepo
  ])

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return allOptions
    }
    return allOptions.filter(
      (opt) =>
        opt.repo.displayName.toLowerCase().includes(q) ||
        opt.hostLabel.toLowerCase().includes(q) ||
        opt.pathHint.toLowerCase().includes(q) ||
        opt.repo.path.toLowerCase().includes(q) ||
        (opt.branchLabel?.toLowerCase().includes(q) ?? false)
    )
  }, [allOptions, query])

  const selectedOption =
    allOptions.find((opt) => opt.id === props.targetWorktreeId) ??
    allOptions.find((opt) => opt.repo.id === props.targetRepo?.id) ??
    null

  const triggerLabel = selectedOption
    ? selectedOption.isSecondaryWorktree && selectedOption.branchLabel
      ? `${selectedOption.repo.displayName} (${selectedOption.branchLabel})`
      : selectedOption.repo.displayName
    : (props.targetRepo?.displayName ?? t('studio.project.select', 'Project'))

  const safeHighlight =
    filteredOptions.length === 0 ? -1 : Math.min(highlightedIndex, filteredOptions.length - 1)

  const handleSelect = (worktreeId: string): void => {
    updateStudioUiState({ draftTargetWorktreeId: worktreeId })
    setOpen(false)
    setQuery('')
  }

  const handleOpenAddProject = (): void => {
    setOpen(false)
    setQuery('')
    useAppStore.getState().openModal('add-repo')
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          setQuery('')
        } else {
          setHighlightedIndex(0)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-14 max-w-36 shrink"
          data-studio-project-picker="true"
          title={triggerLabel}
          aria-label={t('studio.projectPicker.ariaLabel', 'Select project: {{project}}', {
            project: triggerLabel
          })}
        >
          {selectedOption && !selectedOption.isFolder ? (
            <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Folder className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 truncate text-foreground/90">{triggerLabel}</span>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-80">
        <div className="mb-2 flex items-center gap-1.5 rounded-md border border-border bg-input/40 px-2 py-1">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setHighlightedIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && filteredOptions.length > 0) {
                e.preventDefault()
                setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length)
              } else if (e.key === 'ArrowUp' && filteredOptions.length > 0) {
                e.preventDefault()
                setHighlightedIndex(
                  (prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length
                )
              } else if (e.key === 'Enter' && !isImeOwnedKeyboardEvent(e) && safeHighlight >= 0) {
                e.preventDefault()
                const chosen = filteredOptions[safeHighlight]
                if (chosen) {
                  handleSelect(chosen.id)
                }
              }
            }}
            placeholder={t('studio.projectPicker.search', 'Search projects, branches, or paths…')}
            aria-label={t('studio.projectPicker.search', 'Search projects, branches, or paths…')}
            className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        <div className="scrollbar-sleek max-h-64 overflow-y-auto">
          {filteredOptions.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground">
              {t('studio.projectPicker.empty', 'No matching project folders')}
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = opt.id === selectedOption?.id
              const isHighlighted = idx === safeHighlight
              const previous = idx > 0 ? filteredOptions[idx - 1] : null
              const showHostHeading =
                !previous ||
                previous.hostLabel !== opt.hostLabel ||
                previous.isLocal !== opt.isLocal
              return (
                <React.Fragment key={opt.id}>
                  {showHostHeading ? (
                    <div
                      className={cn(
                        'px-2 pb-1 text-3xs font-semibold tracking-wider text-muted-foreground uppercase',
                        idx > 0 ? 'mt-2 border-t border-border pt-2' : 'pt-0.5'
                      )}
                    >
                      {opt.hostLabel}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(opt.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent',
                      isHighlighted && 'bg-accent/70',
                      opt.isSecondaryWorktree && 'ps-5'
                    )}
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      {opt.isFolder ? (
                        <Folder className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <FolderGit2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="flex min-w-0 flex-col">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">
                            {opt.repo.displayName}
                          </span>
                          {opt.branchLabel ? (
                            <span className="inline-flex max-w-28 shrink-0 items-center gap-0.5 truncate rounded-full bg-secondary px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
                              <GitBranch className="size-2.5 shrink-0" />
                              <span className="truncate">{opt.branchLabel}</span>
                            </span>
                          ) : null}
                        </span>
                        <span className="truncate font-mono text-3xs text-muted-foreground">
                          {opt.pathHint}
                        </span>
                      </span>
                    </span>
                    {isSelected ? <Check className="size-3.5 shrink-0 text-foreground" /> : null}
                  </button>
                </React.Fragment>
              )
            })
          )}
        </div>

        <div className="mt-1.5 border-t border-border pt-1.5">
          <button
            type="button"
            onClick={handleOpenAddProject}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <FolderPlus className="size-3.5 shrink-0" />
            <span>{t('studio.projectPicker.addFolder', 'Open project folder…')}</span>
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
