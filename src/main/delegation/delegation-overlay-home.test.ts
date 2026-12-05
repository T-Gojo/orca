import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isWindowsRegistryHive, mirrorDirectoryExcept } from './delegation-overlay-home'

describe('isWindowsRegistryHive', () => {
  it('matches profile hive files and their logs, case-insensitively', () => {
    for (const name of ['NTUSER.DAT', 'ntuser.dat.LOG1', 'ntuser.ini', 'UsrClass.dat']) {
      expect(isWindowsRegistryHive(name)).toBe(true)
    }
  })

  it('leaves ordinary dotfiles alone', () => {
    for (const name of ['.gitconfig', 'ntuser', 'notes.dat', '.npmrc']) {
      expect(isWindowsRegistryHive(name)).toBe(false)
    }
  })
})

describe('mirrorDirectoryExcept', () => {
  const dirs: string[] = []
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
  })

  it.runIf(process.platform === 'win32')(
    'skips registry hives but copies other files',
    async () => {
      const real = await mkdtemp(join(tmpdir(), 'overlay-real-'))
      const overlay = await mkdtemp(join(tmpdir(), 'overlay-home-'))
      dirs.push(real, overlay)
      await writeFile(join(real, 'NTUSER.DAT'), 'hive')
      await writeFile(join(real, '.gitconfig'), '[user]')
      await mirrorDirectoryExcept(real, overlay, [])
      expect((await readdir(overlay)).sort()).toEqual(['.gitconfig'])
    }
  )
})
