import type React from 'react'
import { useCallback, useState } from 'react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { tryExecuteStudioSlashCommand } from './studio-cli-slash-executor'
import { useStudioSlashMenuOptions, type StudioSlashMenuOption } from './StudioSlashCommandPopover'

// Fork: shared keyboard + pointer `/` slash-command controller for Studio composers.

export function useStudioSlashComposer(args: {
  agent: TuiAgent
  draft: string
  setDraft: (value: string) => void
  worktreeId: string | null
  stageWithoutSession: boolean
  onSubmitPrompt: (text: string) => void
}) {
  const { agent, draft, setDraft, worktreeId, stageWithoutSession, onSubmitPrompt } = args
  const [rawIndex, setRawIndex] = useState(0)
  const [dismissedForDraft, setDismissedForDraft] = useState<string | null>(null)

  const menu = useStudioSlashMenuOptions({
    agent,
    draft,
    worktreeId,
    dismissedForDraft
  })

  const activeIndex =
    menu.options.length === 0 ? 0 : Math.min(rawIndex, Math.max(0, menu.options.length - 1))

  const pickOption = useCallback(
    (option: StudioSlashMenuOption) => {
      if (option.kind === 'command') {
        const executed = tryExecuteStudioSlashCommand({
          draft: `/${option.name}`,
          agent,
          worktreeId,
          stageWithoutSession
        })
        if (executed) {
          setDraft('')
          setDismissedForDraft(null)
          setRawIndex(0)
          return
        }
        if (!option.argumentHint && !stageWithoutSession) {
          setDismissedForDraft(null)
          setRawIndex(0)
          onSubmitPrompt(`/${option.name}`)
          return
        }
      }
      setDraft(`/${option.name} `)
      setDismissedForDraft(null)
      setRawIndex(0)
    },
    [agent, onSubmitPrompt, setDraft, stageWithoutSession, worktreeId]
  )

  const submitDraft = useCallback(() => {
    if (
      tryExecuteStudioSlashCommand({
        draft,
        agent,
        worktreeId,
        stageWithoutSession
      })
    ) {
      setDraft('')
      setDismissedForDraft(null)
      setRawIndex(0)
      return
    }
    onSubmitPrompt(draft)
  }, [agent, draft, onSubmitPrompt, setDraft, stageWithoutSession, worktreeId])

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing) {
        return
      }
      if (menu.open && menu.options.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          setRawIndex((prev) => (prev + 1) % menu.options.length)
          return
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault()
          setRawIndex((prev) => (prev - 1 + menu.options.length) % menu.options.length)
          return
        }
        if (e.key === 'Tab') {
          const target = menu.options[activeIndex]
          if (target) {
            e.preventDefault()
            setDraft(`/${target.name} `)
            setDismissedForDraft(null)
            setRawIndex(0)
          }
          return
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          const target = menu.options[activeIndex]
          if (target) {
            e.preventDefault()
            pickOption(target)
          }
          return
        }
      }
      if (menu.open && e.key === 'Escape') {
        e.preventDefault()
        setDismissedForDraft(draft)
        return
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        submitDraft()
      }
    },
    [activeIndex, draft, menu.open, menu.options, pickOption, setDraft, submitDraft]
  )

  return {
    submitDraft,
    onKeyDown,
    popoverProps: {
      open: menu.open,
      options: menu.options,
      activeIndex,
      skillsLoading: menu.skillsLoading,
      onHoverIndex: setRawIndex,
      onPick: pickOption
    }
  }
}
