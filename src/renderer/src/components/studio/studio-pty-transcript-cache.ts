// Fork: bounded in-memory PTY conversation cache keyed by ptyId so drawer toggles & cross-CLI handover preserve turns.

export type StudioPtyBridgeTurn = {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
}

type CachedPtyConversation = {
  turns: StudioPtyBridgeTurn[]
  liveOutput: string
  updatedAt: number
}

const MAX_CACHED_PTYS = 24
const ptyConversationMap = new Map<string, CachedPtyConversation>()

export function readCachedPtyConversation(ptyId: string | null | undefined): {
  turns: StudioPtyBridgeTurn[]
  liveOutput: string
} {
  if (!ptyId) {
    return { turns: [], liveOutput: '' }
  }
  const found = ptyConversationMap.get(ptyId)
  return found
    ? { turns: found.turns, liveOutput: found.liveOutput }
    : { turns: [], liveOutput: '' }
}

export function writeCachedPtyConversation(
  ptyId: string | null | undefined,
  next: { turns: StudioPtyBridgeTurn[]; liveOutput: string }
): void {
  if (!ptyId) {
    return
  }
  ptyConversationMap.set(ptyId, {
    turns: next.turns.slice(-80),
    liveOutput: next.liveOutput.slice(-32_000),
    updatedAt: Date.now()
  })
  if (ptyConversationMap.size > MAX_CACHED_PTYS) {
    let oldestKey: string | null = null
    let oldestAt = Infinity
    for (const [key, entry] of ptyConversationMap) {
      if (entry.updatedAt < oldestAt) {
        oldestAt = entry.updatedAt
        oldestKey = key
      }
    }
    if (oldestKey) {
      ptyConversationMap.delete(oldestKey)
    }
  }
}

export function formatCachedPtyTranscript(ptyId: string | null | undefined): string {
  const { turns, liveOutput } = readCachedPtyConversation(ptyId)
  const blocks: string[] = []
  for (const turn of turns) {
    const label = turn.role === 'user' ? 'User' : 'Assistant'
    if (turn.text.trim()) {
      blocks.push(`${label}:\n${turn.text.trim()}`)
    }
  }
  if (liveOutput.trim()) {
    blocks.push(`Assistant (latest terminal output):\n${liveOutput.trim()}`)
  }
  return blocks.join('\n\n')
}
