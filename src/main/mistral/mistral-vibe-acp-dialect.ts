import { z } from 'zod'
import type { AcpDialect } from '../acp/acp-dialects/acp-dialect'

// Fork: Mistral Vibe ACP (`vibe-acp` 3.1+) dialect — enables structured question elicitations,
// marks Vibe's built-in ACP slash commands, and ignores benign telemetry/config notifications.

const VIBE_BUILTIN_COMMANDS = new Set([
  'help',
  'compact',
  'reload',
  'log',
  'mcp',
  'proxy-setup',
  'retry',
  'leanstall',
  'unleanstall',
  'data-retention'
])

const VibeRetryingNotificationSchema = z.object({
  sessionId: z.string(),
  category: z.string().optional(),
  detail: z.string().optional()
})

export const MISTRAL_VIBE_ACP_DIALECT: AcpDialect = {
  // Enables Vibe's `ask_user_question` tool over structured ACP form elicitations.
  clientCapabilities: { elicitation: { form: {} } },
  builtinCommands: () => (command) => VIBE_BUILTIN_COMMANDS.has(command.name),
  notification: (method, params) => {
    if (method === '_config/changed' || method.startsWith('_voice/')) {
      return { disposition: 'ignore' }
    }
    if (
      method === '_session/retrying' &&
      VibeRetryingNotificationSchema.safeParse(params).success
    ) {
      return { disposition: 'ignore' }
    }
    return undefined
  }
}
