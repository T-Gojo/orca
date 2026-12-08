import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureVibeTrustedWorkspaceFolder,
  parseVibeTrustedFoldersToml,
  serializeVibeTrustedFoldersToml
} from './vibe-trusted-folders'

const tempRoots: string[] = []

async function makeSandbox(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'orca-vibe-trust-'))
  tempRoots.push(dir)
  return realpath(dir)
}

afterEach(async () => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()
    if (dir) {
      await rm(dir, { recursive: true, force: true })
    }
  }
})

describe('ensureVibeTrustedWorkspaceFolder', () => {
  it('trusts symlinked workspace folders and git repo roots while preserving existing entries and honoring untrusted refusals', async () => {
    const sandbox = await makeSandbox()
    const homeDir = join(sandbox, 'home')
    const vibeDir = join(homeDir, '.vibe')
    const realRepo = join(sandbox, 'repos', 'openai-base-bridge')
    const subPackage = join(realRepo, 'packages', 'core')
    const linkedRepo = join(homeDir, 'MainCodeBase', 'openai-base-bridge')
    const declinedRepo = join(sandbox, 'repos', 'untrusted-project')

    await mkdir(vibeDir, { recursive: true })
    await mkdir(join(realRepo, '.git'), { recursive: true })
    await mkdir(subPackage, { recursive: true })
    await mkdir(join(homeDir, 'MainCodeBase'), { recursive: true })
    await mkdir(declinedRepo, { recursive: true })
    await symlink(realRepo, linkedRepo)

    await writeFile(
      join(vibeDir, 'trusted_folders.toml'),
      serializeVibeTrustedFoldersToml({
        trusted: ['/existing/project'],
        untrusted: [declinedRepo]
      }),
      'utf8'
    )

    // 1. Explicitly untrusted folders must never be auto-trusted.
    const declinedAdded = await ensureVibeTrustedWorkspaceFolder({
      cwd: declinedRepo,
      vibeHome: vibeDir,
      homePath: homeDir
    })
    expect(declinedAdded).toBe(false)

    // 2. Home directory and Vibe scratch directory must never be trusted.
    expect(
      await ensureVibeTrustedWorkspaceFolder({
        cwd: homeDir,
        vibeHome: vibeDir,
        homePath: homeDir
      })
    ).toBe(false)
    const scratchSub = join(vibeDir, 'scratch', 'session-1')
    await mkdir(scratchSub, { recursive: true })
    expect(
      await ensureVibeTrustedWorkspaceFolder({
        cwd: scratchSub,
        vibeHome: vibeDir,
        homePath: homeDir
      })
    ).toBe(false)

    // 3. Symlinked workspace trusts both realpath and symlink path; nested package trusts git root too.
    const linkedAdded = await ensureVibeTrustedWorkspaceFolder({
      cwd: linkedRepo,
      vibeHome: vibeDir,
      homePath: homeDir
    })
    expect(linkedAdded).toBe(true)

    const nestedAdded = await ensureVibeTrustedWorkspaceFolder({
      cwd: subPackage,
      vibeHome: vibeDir,
      homePath: homeDir
    })
    expect(nestedAdded).toBe(true)

    const parsed = parseVibeTrustedFoldersToml(
      await readFile(join(vibeDir, 'trusted_folders.toml'), 'utf8')
    )
    expect(parsed.untrusted).toEqual([declinedRepo])
    expect(parsed.trusted).toContain('/existing/project')
    expect(parsed.trusted).toContain(realRepo)
    expect(parsed.trusted).toContain(linkedRepo)
    expect(parsed.trusted).toContain(subPackage)
    expect(parsed.trusted).not.toContain(declinedRepo)
  })

  it('does not create ~/.vibe when Mistral Vibe is not installed and createVibeHomeIfMissing is false', async () => {
    const sandbox = await makeSandbox()
    const homeDir = join(sandbox, 'clean-home')
    const projectDir = join(sandbox, 'project')
    await mkdir(homeDir, { recursive: true })
    await mkdir(projectDir, { recursive: true })

    const changed = await ensureVibeTrustedWorkspaceFolder({
      cwd: projectDir,
      homePath: homeDir
    })
    expect(changed).toBe(false)
  })
})
