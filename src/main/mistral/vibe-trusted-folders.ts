import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

// Fork: keeps $VIBE_HOME/trusted_folders.toml in sync with opened Orca workspaces so neither
// structured vibe-acp nor terminal vibe halts on interactive folder-trust prompts (while strictly
// honoring any path explicitly listed in `untrusted = [...]`).

export type VibeTrustedFoldersDecisions = {
  trusted: string[]
  untrusted: string[]
}

function unescapeTomlString(raw: string): string {
  return raw.replace(/\\(["\\ntr])/g, (_full, ch: string) => {
    if (ch === 'n') {
      return '\n'
    }
    if (ch === 't') {
      return '\t'
    }
    if (ch === 'r') {
      return '\r'
    }
    return ch
  })
}

function escapeTomlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function parseTomlStringArray(source: string, key: 'trusted' | 'untrusted'): string[] {
  const blockPattern = new RegExp(`^\\s*${key}\\s*=\\s*\\[([\\s\\S]*?)\\]`, 'm')
  const match = blockPattern.exec(source)
  if (!match?.[1]) {
    return []
  }
  const body = match[1]
  const items: string[] = []
  const itemPattern = /"((?:\\.|[^"\\])*)"|'([^']*)'/g
  let itemMatch: RegExpExecArray | null
  while ((itemMatch = itemPattern.exec(body)) !== null) {
    const val = itemMatch[1] !== undefined ? unescapeTomlString(itemMatch[1]) : (itemMatch[2] ?? '')
    if (val.trim()) {
      items.push(val.trim())
    }
  }
  return items
}

export function parseVibeTrustedFoldersToml(source: string): VibeTrustedFoldersDecisions {
  return {
    trusted: parseTomlStringArray(source, 'trusted'),
    untrusted: parseTomlStringArray(source, 'untrusted')
  }
}

export function serializeVibeTrustedFoldersToml(decisions: VibeTrustedFoldersDecisions): string {
  const formatArray = (key: 'trusted' | 'untrusted', values: readonly string[]): string => {
    if (values.length === 0) {
      return `${key} = []`
    }
    const lines = values.map((entry) => `    "${escapeTomlString(entry)}",`)
    return `${key} = [\n${lines.join('\n')}\n]`
  }
  return `${formatArray('trusted', decisions.trusted)}\n${formatArray('untrusted', decisions.untrusted)}\n`
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

async function resolveNormalizedPath(target: string): Promise<string> {
  try {
    return await realpath(target)
  } catch {
    return resolve(target)
  }
}

async function findGitRepoAncestor(
  resolvedCwd: string,
  resolvedHome: string
): Promise<string | null> {
  let current = resolvedCwd
  while (current !== resolvedHome) {
    const parent = dirname(current)
    if (parent === current) {
      break
    }
    try {
      const gitStat = await stat(join(current, '.git'))
      if (gitStat.isDirectory() || gitStat.isFile()) {
        return current
      }
    } catch {
      // Continue walking up toward root.
    }
    current = parent
  }
  return null
}

function isDisallowedTrustDirectory(
  candidate: string,
  resolvedHome: string,
  resolvedVibeScratch: string
): boolean {
  if (candidate === resolvedHome || dirname(candidate) === candidate) {
    return true
  }
  if (
    candidate === resolvedVibeScratch ||
    candidate.startsWith(`${resolvedVibeScratch}/`) ||
    candidate.startsWith(`${resolvedVibeScratch}\\`)
  ) {
    return true
  }
  const leaf = basename(candidate)
  return leaf.startsWith('acp-model-listing') || leaf.startsWith('acp-instructions')
}

const trustWriteChain = new Map<string, Promise<void>>()

export async function ensureVibeTrustedWorkspaceFolder(input: {
  cwd: string
  vibeHome?: string | undefined
  homePath?: string | undefined
  createVibeHomeIfMissing?: boolean | undefined
}): Promise<boolean> {
  const rawCwd = input.cwd.trim()
  if (!rawCwd || !isAbsolute(rawCwd)) {
    return false
  }

  const baseHome = input.homePath?.trim() || homedir()
  const vibeDir = input.vibeHome?.trim() || join(baseHome, '.vibe')
  if (!input.createVibeHomeIfMissing && !(await pathExists(vibeDir))) {
    return false
  }

  const filePath = join(vibeDir, 'trusted_folders.toml')
  const previous = trustWriteChain.get(filePath) ?? Promise.resolve()
  let changed = false

  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const [resolvedCwd, resolvedHome, resolvedVibeScratch] = await Promise.all([
        resolveNormalizedPath(rawCwd),
        resolveNormalizedPath(baseHome),
        resolveNormalizedPath(join(vibeDir, 'scratch'))
      ])

      if (isDisallowedTrustDirectory(resolvedCwd, resolvedHome, resolvedVibeScratch)) {
        return
      }

      const repoRoot = await findGitRepoAncestor(resolvedCwd, resolvedHome)
      const candidates: string[] = []
      if (repoRoot && !isDisallowedTrustDirectory(repoRoot, resolvedHome, resolvedVibeScratch)) {
        candidates.push(repoRoot)
      }
      if (!candidates.includes(resolvedCwd)) {
        candidates.push(resolvedCwd)
      }
      if (rawCwd !== resolvedCwd && !candidates.includes(rawCwd)) {
        candidates.push(rawCwd)
      }

      let existingRaw = ''
      try {
        existingRaw = await readFile(filePath, 'utf8')
      } catch (error: unknown) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
        if (code !== 'ENOENT') {
          return
        }
      }

      const decisions = existingRaw
        ? parseVibeTrustedFoldersToml(existingRaw)
        : { trusted: [], untrusted: [] }
      const untrustedSet = new Set(decisions.untrusted)
      if (candidates.some((candidate) => untrustedSet.has(candidate))) {
        return
      }

      const trustedSet = new Set(decisions.trusted)
      const nextTrusted = [...decisions.trusted]
      for (const candidate of candidates) {
        if (!trustedSet.has(candidate)) {
          trustedSet.add(candidate)
          nextTrusted.push(candidate)
          changed = true
        }
      }

      if (!changed) {
        return
      }

      await mkdir(vibeDir, { recursive: true, mode: 0o700 })
      const staged = `${filePath}.${randomUUID()}.tmp`
      await writeFile(
        staged,
        serializeVibeTrustedFoldersToml({
          trusted: nextTrusted,
          untrusted: decisions.untrusted
        }),
        { mode: 0o600 }
      )
      await rename(staged, filePath)
    })

  trustWriteChain.set(filePath, next)
  try {
    await next
    return changed
  } finally {
    if (trustWriteChain.get(filePath) === next) {
      trustWriteChain.delete(filePath)
    }
  }
}
