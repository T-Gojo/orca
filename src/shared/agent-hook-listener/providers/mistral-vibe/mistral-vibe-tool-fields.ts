// Fork (FORK.md §10): tool and reply fields of Mistral Vibe hook payloads.
import type { ToolSnapshot } from '../../listener-event'
import {
  deriveFallbackToolInputPreview,
  deriveToolInputPreview,
  hasOwnField,
  readString,
  toolUpdate
} from '../../tool-input-preview'

/** `file_system.bash` / `mcp_linear.create_issue`: the short name keys Orca's input previews. */
function shortToolName(toolName: string | undefined): string | undefined {
  return toolName?.slice(toolName.lastIndexOf('.') + 1) || toolName
}

export function extractMistralVibeToolFields(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  if (eventName === 'pre_tool' || eventName === 'post_tool') {
    const toolName = readString(hookPayload, 'tool_name')
    const toolInput = hookPayload.tool_input
    return toolUpdate(
      {
        toolName,
        toolInput:
          deriveToolInputPreview(shortToolName(toolName), toolInput) ??
          deriveFallbackToolInputPreview(toolInput)
      },
      { hasToolInputField: hasOwnField(hookPayload, 'tool_input') }
    )
  }
  if (eventName === 'post_agent') {
    const reply = readString(hookPayload, 'response_text')
    return reply ? { lastAssistantMessage: reply } : {}
  }
  return {}
}
