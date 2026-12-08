import {
  describeActiveToolCall,
  formatActiveToolLabel
} from '../../../shared/native-chat/tools/native-chat-tool-activity'
import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
import {
  MAX_PROVIDER_ACTIVITY_LENGTH,
  PROVIDER_COMPACTING_ACTIVITY,
  providerActivityText
} from '../../native-chat/agent-session-wire/providers/provider-frame-activity'

// Fork: derives live turn progress lines from standard official ACP protocol timeline events.

function summarizePlanDocument(markdown: string): string | null {
  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- ['))
  if (lines.length === 0) {
    return null
  }
  let completed = 0
  let activeTitle: string | null = null
  let firstPending: string | null = null
  for (const line of lines) {
    const match = /^- \[([x ~])\]\s+(.+)$/i.exec(line)
    if (!match) {
      continue
    }
    const marker = match[1]?.toLowerCase()
    const title = match[2]?.trim() || ''
    if (marker === 'x') {
      completed += 1
    } else if (marker === '~' && !activeTitle && title) {
      activeTitle = title
    } else if (marker === ' ' && !firstPending && title) {
      firstPending = title
    }
  }
  const current = activeTitle ?? firstPending
  const stepNum = Math.min(lines.length, completed + (current ? 1 : 0))
  const prefix = `Step ${stepNum}/${lines.length}`
  const cleaned = current ? providerActivityText(current) : null
  return cleaned ? `${prefix} · ${cleaned}` : `${prefix} completed`
}

function extractReasoningHeadline(buffer: string): string | null | undefined {
  const trimmed = buffer.trimStart()
  if (!trimmed) {
    return undefined
  }
  const firstLine = trimmed.split(/\r?\n/, 1)[0]?.trim() ?? ''
  if (!firstLine) {
    return undefined
  }
  if (firstLine.startsWith('**') && !/\*\*.+\*\*/.test(firstLine) && !/\r?\n/.test(trimmed)) {
    return undefined
  }
  const boldMatch = /^\*\*(.+?)\*\*/.exec(firstLine)
  return providerActivityText(boldMatch ? boldMatch[1] : firstLine)
}

export class AcpLiveTurnActivity {
  private reasoningBuffer = ''
  private lastEmitted: string | null = null

  reset(): void {
    this.reasoningBuffer = ''
    this.lastEmitted = null
  }

  augment(events: readonly ProviderTimelineEvent[]): ProviderTimelineEvent[] {
    const out: ProviderTimelineEvent[] = []
    for (const event of events) {
      out.push(event)
      const next = this.derive(event)
      if (next !== undefined && next !== this.lastEmitted) {
        this.lastEmitted = next
        out.push({ type: 'activity', text: next })
      }
    }
    return out
  }

  private derive(event: ProviderTimelineEvent): string | null | undefined {
    if ('producer' in event && event.producer !== undefined) {
      return undefined
    }
    switch (event.type) {
      case 'turn.open':
        this.reasoningBuffer = ''
        this.lastEmitted = null
        return 'Thinking through the request'
      case 'turn.end':
      case 'session.ended':
        this.reset()
        return undefined
      case 'text.delta': {
        if (event.channel === 'assistant') {
          return 'Drafting a response'
        }
        const limit = MAX_PROVIDER_ACTIVITY_LENGTH * 2 + 24
        if (this.reasoningBuffer.length < limit) {
          this.reasoningBuffer += event.text.slice(0, limit - this.reasoningBuffer.length)
        }
        const headline = extractReasoningHeadline(this.reasoningBuffer)
        return headline ?? (this.lastEmitted ? undefined : 'Thinking through the request')
      }
      case 'item.open':
      case 'item.update':
      case 'item.close': {
        const { body } = event
        if (body.kind === 'tool-call') {
          this.reasoningBuffer = ''
          if (body.state === 'running') {
            const descriptor = describeActiveToolCall({
              type: 'tool-call',
              name: body.name,
              input: body.input,
              state: body.state
            })
            return providerActivityText(formatActiveToolLabel(descriptor)) ?? 'Using a tool'
          }
          return 'Reviewing tool results'
        }
        if (body.kind === 'agent-start' || body.kind === 'agent-handoff') {
          return 'Coordinating with subagent'
        }
        if (body.kind === 'status' && body.presentation === 'plan-document') {
          return summarizePlanDocument(body.text)
        }
        return undefined
      }
      case 'provider.frame':
        if (
          event.frameKind === 'compaction_update' ||
          event.frameKind === 'compaction_summary_chunk'
        ) {
          return PROVIDER_COMPACTING_ACTIVITY
        }
        return undefined
      case 'activity':
      case 'context.usage':
      case 'input.accepted':
      case 'request.open':
      case 'request.subject':
      case 'request.withdrawn':
      case 'text.close':
        return undefined
    }
  }
}
