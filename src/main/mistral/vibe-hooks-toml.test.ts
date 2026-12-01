import { describe, expect, it } from 'vitest'
import { parse } from 'smol-toml'
import { createManagedCommandMatcher } from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import {
  applyManagedVibeHooks,
  readManagedVibeHookNames,
  removeManagedVibeHooks,
  VIBE_MANAGED_HOOKS
} from './vibe-hooks-toml'

const isManaged = createManagedCommandMatcher('mistral-vibe-hook.sh')
const command = wrapPosixHookCommand("/Users/o'neil/.orca/agent-hooks/mistral-vibe-hook.sh")

// A user's own hook, the fork's delegation hook and a stray table must survive Orca's edits byte for byte.
const USER_TEXT = `# my hooks
[[hooks]]
name = "deny-rm-rf"
type = "pre_tool"
match = "bash"
command = "uv run python /path/to/guard-bash"

# >>> orca-auto-delegation (fork.sh) >>>
[[hooks]]
name = "orca-auto-delegation"
type = "pre_agent"
match = "main"
command = "ORCA_DELEGATION_AGENT=mistral-vibe /bin/sh ~/.vibe/hooks/orca-auto-delegation.sh"
timeout = 8
# <<< orca-auto-delegation (fork.sh) <<<
`

describe('Vibe hooks.toml managed tables', () => {
  it('adds every Orca table once, keeps user tables, and removes back to the original bytes', () => {
    const installed = applyManagedVibeHooks(USER_TEXT, command, isManaged)
    expect(applyManagedVibeHooks(installed, command, isManaged)).toBe(installed)

    const { hooks } = parse(installed)
    const tables = Array.isArray(hooks) ? hooks : []
    const field = (table: unknown, key: string): unknown =>
      typeof table === 'object' && table !== null
        ? Object.entries(table).find(([k]) => k === key)?.[1]
        : undefined
    const names = tables.map((table) => field(table, 'name'))
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual([
      'deny-rm-rf',
      'orca-auto-delegation',
      ...VIBE_MANAGED_HOOKS.map((hook) => hook.name)
    ])
    expect(field(tables.at(-1), 'command')).toBe(command)
    expect(readManagedVibeHookNames(installed, isManaged)).toEqual(
      new Set(VIBE_MANAGED_HOOKS.map((hook) => hook.name))
    )

    expect(removeManagedVibeHooks(installed, isManaged)).toEqual({ text: USER_TEXT, changed: true })
  })
})
