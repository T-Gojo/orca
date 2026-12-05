import { z } from 'zod'

// Fork (FORK.md §19).
export const MachineChatReleaseParams = z.strictObject({
  sessionId: z.string().min(1).max(256)
})
