import { ArrowUp } from 'lucide-react'
import { cn } from '../../../../lib/class-names'
import { useTranslate } from '../../../../i18n/use-translate'
import { NativeChatCopyButton } from './NativeChatCopyButton'
import { NativeChatMessageTimestamp } from '../rows/NativeChatMessageTimestamp'
import { withoutNativeChatVisualDirectiveLines } from '../../../../../../shared/native-chat/visuals/native-chat-visual-directive'

function isTallResponseMarkdown(markdown: string): boolean {
  if (markdown.length > 1200) {
    return true
  }
  let lines = 1
  for (let idx = 0; idx < markdown.length; idx += 1) {
    if (markdown.charCodeAt(idx) === 10) {
      lines += 1
      if (lines > 24) {
        return true
      }
    }
  }
  return false
}

export function NativeChatAgentControls({
  markdown,
  timestamp,
  onScrollToTop,
  rewind,
  action,
  className
}: {
  markdown: string
  timestamp: number | null
  onScrollToTop: () => void
  /** Fork: turn-level Rewind control placed beside Copy across all CLIs. */
  rewind?: React.ReactNode
  /** A row action of its own, drawn beside Copy (Fork). */
  action?: React.ReactNode
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const showScrollToTop = isTallResponseMarkdown(markdown)
  return (
    // Row chrome, not transcript: find skips it. The row owns a minimum gap above it, so every answer
    // gets at least this much: it collapses with the last block's bottom margin, and a larger one wins.
    <div data-native-chat-find-skip className={cn('mt-1 flex items-center gap-1', className)}>
      {/* A visual line means nothing pasted outside Orca, so the copy leaves it out. An image-only
          response has nothing to copy, so it has no Copy. */}
      {markdown.length > 0 ? (
        <NativeChatCopyButton text={withoutNativeChatVisualDirectiveLines(markdown)} />
      ) : null}
      {rewind}
      {action}
      {showScrollToTop ? (
        <button
          type="button"
          onClick={onScrollToTop}
          aria-label={t('components.native-chat.scrollMessageToTop', 'Scroll this message to top')}
          title={t('components.native-chat.scrollMessageToTop', 'Scroll this message to top')}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-chat-foreground-faint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowUp className="size-3.5" />
        </button>
      ) : null}
      <NativeChatMessageTimestamp timestamp={timestamp} />
    </div>
  )
}
