// Fork (FORK.md §10): Orca's `[[hooks]]` tables in Mistral Vibe's hooks.toml, which users and
// `fork.sh hooks` also write; only marker blocks and tables running Orca's script are Orca's.
import { MANAGED_HOOK_TIMEOUT_SECONDS } from '../agent-hooks/installation/configuration/hook-config-schema'
import {
  findManagedTomlBlocks,
  findRecognizedManagedTables,
  stripManagedTomlRegions,
  type ManagedTomlMarkers,
  type ManagedTomlRegion,
  type RecognizedManagedTable
} from '../agent-hooks/installation/configuration/managed-toml-ownership'

export type ManagedCommandMatcher = (command: string | undefined) => boolean

type VibeHookEntry = { name: string; type: string; match?: string }

/** Vibe 2.21+ hook types; agent hooks run for the main agent only (Vibe's `match = "main"`). */
export const VIBE_MANAGED_HOOKS: readonly VibeHookEntry[] = [
  { name: 'orca-status-pre-agent', type: 'pre_agent', match: 'main' },
  { name: 'orca-status-pre-tool', type: 'pre_tool' },
  { name: 'orca-status-post-tool', type: 'post_tool' },
  { name: 'orca-status-post-agent', type: 'post_agent', match: 'main' },
  {
    name: 'orca-status-notification',
    type: 'notification',
    match: 're:^(?:approval_requested|question_asked|turn_failed)$'
  },
  { name: 'orca-status-session-end', type: 'session_end' }
]

const MARKERS: ManagedTomlMarkers = {
  startMarker: '# >>> orca-managed-vibe-hooks (managed by Orca; do not edit) >>>',
  endMarker: '# <<< orca-managed-vibe-hooks <<<'
}
const HOOK_TABLE_HEADER = '[[hooks]]'

// Unknown multiline extents fail closed so user bytes are never spliced.
function matchManagedHookTable(
  lines: readonly string[],
  index: number,
  isManagedCommand: ManagedCommandMatcher
): { lineCount: number; value: string | null } | null {
  if (lines[index].trim() !== HOOK_TABLE_HEADER) {
    return null
  }
  const pairs = new Map<string, string>()
  let cursor = index + 1
  while (cursor < lines.length) {
    const line = lines[cursor].trim()
    if (line === '' || line.startsWith('[') || line.startsWith('#')) {
      break
    }
    const pair = line.match(/^([A-Za-z_][\w-]*)\s*=\s*(.*)$/)
    if (!pair || pairs.has(pair[1])) {
      return null
    }
    pairs.set(pair[1], pair[2].trim())
    cursor++
  }
  if (keysFollowGap(lines, cursor) || !isManagedCommand(readTomlString(pairs.get('command')))) {
    return null
  }
  return { lineCount: cursor - index, value: readTomlString(pairs.get('name')) ?? null }
}

function keysFollowGap(lines: readonly string[], from: number): boolean {
  for (let cursor = from; cursor < lines.length; cursor++) {
    const line = lines[cursor].trim()
    if (line === '' || line.startsWith('#')) {
      continue
    }
    return !line.startsWith('[')
  }
  return false
}

function readTomlString(value: string | undefined): string | undefined {
  return value?.match(/^"((?:[^"\\]|\\.)*)"/)?.[1] ?? value?.match(/^'([^']*)'/)?.[1]
}

function recognizeManagedTables(
  text: string,
  isManagedCommand: ManagedCommandMatcher
): RecognizedManagedTable<string | null>[] {
  return findRecognizedManagedTables(text, (lines, index) =>
    matchManagedHookTable(lines, index, isManagedCommand)
  )
}

function findOwnedRegions(
  text: string,
  isManagedCommand: ManagedCommandMatcher
): ManagedTomlRegion[] {
  return [
    ...findManagedTomlBlocks(text, MARKERS),
    ...recognizeManagedTables(text, isManagedCommand)
  ]
}

function tomlBasicString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
  return `"${escaped}"`
}

function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

export function buildManagedVibeHooksBlock(command: string, eol = '\n'): string {
  const tables = VIBE_MANAGED_HOOKS.map((hook) =>
    [
      HOOK_TABLE_HEADER,
      `name = ${tomlBasicString(hook.name)}`,
      `type = ${tomlBasicString(hook.type)}`,
      ...(hook.match ? [`match = ${tomlBasicString(hook.match)}`] : []),
      `command = ${tomlBasicString(command)}`,
      `timeout = ${MANAGED_HOOK_TIMEOUT_SECONDS}`
    ].join(eol)
  )
  return [MARKERS.startMarker, tables.join(eol + eol), MARKERS.endMarker].join(eol)
}

/** A top-level `hooks = [...]` array cannot coexist with `[[hooks]]` tables in one TOML file. */
export function hasInlineVibeHooksArray(text: string): boolean {
  return /^\s*hooks\s*=/m.test(text.split(/^\s*\[/m)[0] ?? '')
}

export function applyManagedVibeHooks(
  text: string,
  command: string,
  isManagedCommand: ManagedCommandMatcher
): string {
  const eol = detectEol(text)
  const rest = stripManagedTomlRegions(text, findOwnedRegions(text, isManagedCommand)).text.replace(
    /\s+$/,
    ''
  )
  const block = buildManagedVibeHooksBlock(command, eol)
  return rest.length > 0 ? `${rest}${eol}${eol}${block}${eol}` : `${block}${eol}`
}

export function removeManagedVibeHooks(
  text: string,
  isManagedCommand: ManagedCommandMatcher
): { text: string; changed: boolean } {
  const stripped = stripManagedTomlRegions(text, findOwnedRegions(text, isManagedCommand))
  if (!stripped.changed) {
    return { text, changed: false }
  }
  const trimmed = stripped.text.replace(/\s+$/, '')
  return { text: trimmed.length > 0 ? `${trimmed}${detectEol(text)}` : '', changed: true }
}

/** Names of the Orca tables present, wherever hand edits moved them. */
export function readManagedVibeHookNames(
  text: string,
  isManagedCommand: ManagedCommandMatcher
): Set<string> {
  const names = new Set<string>()
  for (const table of recognizeManagedTables(text, isManagedCommand)) {
    if (table.value) {
      names.add(table.value)
    }
  }
  return names
}
