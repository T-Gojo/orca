#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import glibcVerification from './linux/verify-linux-glibc-floor.cjs'
import { MACOS_DEPLOYMENT_TARGET } from './posix/build-provider-exec.mjs'
import {
  findDynamicVcRuntimeImports,
  readPeImportedDllNames
} from './windows/windows-pe-imports.mjs'

const TARGETS = {
  darwin: { arm64: 'aarch64-apple-darwin', x64: 'x86_64-apple-darwin' },
  win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
  linux: { x64: 'x86_64-unknown-linux-gnu', arm64: 'aarch64-unknown-linux-gnu' }
}

const LINUX_MUSL_TARGETS = {
  x64: 'x86_64-unknown-linux-musl',
  arm64: 'aarch64-unknown-linux-musl'
}

function collectRustSources(dir, prefix = '') {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  )) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      files.push(...collectRustSources(join(dir, entry.name), rel))
    } else if (entry.isFile() && entry.name.endsWith('.rs')) {
      files.push(rel)
    }
  }
  return files
}

function resolveBuildTarget(platform, arch, crateRoot) {
  if (platform === 'linux') {
    const muslTarget = LINUX_MUSL_TARGETS[arch]
    if (muslTarget) {
      const list = spawnSync('rustup', ['target', 'list', '--installed'], {
        cwd: crateRoot,
        encoding: 'utf8'
      })
      if (list.status === 0) {
        const installed = list.stdout.split(/\r?\n/).map((line) => line.trim())
        if (installed.includes(muslTarget)) {
          return { target: muslTarget, staticMusl: true }
        }
        const added = spawnSync('rustup', ['target', 'add', muslTarget], {
          cwd: crateRoot,
          stdio: 'inherit'
        })
        if (added.status === 0) {
          return { target: muslTarget, staticMusl: true }
        }
      }
    }
  }
  const target = TARGETS[platform]?.[arch] ?? null
  if (target && platform === 'darwin' && arch !== process.arch) {
    spawnSync('rustup', ['target', 'add', target], { cwd: crateRoot, stdio: 'inherit' })
  }
  return { target, staticMusl: false }
}

export function orcaRustEngineFingerprint(root, platform, arch, targetLabel) {
  const crateRoot = join(root, 'native', 'orca-rust-engine')
  const hash = createHash('sha256').update(`${platform}-${arch}:${targetLabel}`)
  const inputs = [
    join(crateRoot, 'Cargo.toml'),
    join(crateRoot, 'Cargo.lock'),
    join(crateRoot, 'build.rs'),
    join(crateRoot, 'app.manifest'),
    join(crateRoot, '.cargo', 'config.toml'),
    join(root, 'config/scripts/native-build/build-orca-rust-engine.mjs'),
    ...collectRustSources(join(crateRoot, 'src')).map((rel) => join(crateRoot, 'src', rel))
  ]
  for (const input of inputs) {
    if (existsSync(input)) {
      hash.update('\0').update(readFileSync(input))
    }
  }
  return hash.digest('hex')
}

export function buildOrcaRustEngine({
  root = resolve(import.meta.dirname, '../../..'),
  platform = process.platform,
  arch = process.arch,
  outputPath,
  optional = false
} = {}) {
  const binName = platform === 'win32' ? 'orca-rust-engine.exe' : 'orca-rust-engine'
  const resolvedOutput =
    outputPath ?? join(root, 'native', 'orca-rust-engine', '.build', `${platform}-${arch}`, binName)
  const stamp = `${resolvedOutput}.sha256`
  const crateRoot = join(root, 'native', 'orca-rust-engine')

  const cargoProbe = spawnSync('cargo', ['--version'], { stdio: 'ignore' })
  if (cargoProbe.status !== 0) {
    if (optional) {
      console.warn('[native-build] cargo unavailable; skipping optional orca-rust-engine build')
      return null
    }
    throw new Error('cargo is required to build native/orca-rust-engine')
  }

  const { target, staticMusl } = resolveBuildTarget(platform, arch, crateRoot)
  const targetLabel = target ?? `${platform}-${arch}`
  const fingerprint = orcaRustEngineFingerprint(root, platform, arch, targetLabel)

  if (
    existsSync(resolvedOutput) &&
    existsSync(stamp) &&
    readFileSync(stamp, 'utf8') === fingerprint
  ) {
    if (platform !== 'win32') {
      chmodSync(resolvedOutput, 0o755)
    }
    return resolvedOutput
  }

  mkdirSync(dirname(resolvedOutput), { recursive: true })
  rmSync(stamp, { force: true })

  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const targetDir = join(crateRoot, 'target')
  const env = {
    ...process.env,
    ORCA_RUST_ENGINE_VERSION: version,
    ...(platform === 'darwin' ? { MACOSX_DEPLOYMENT_TARGET: MACOS_DEPLOYMENT_TARGET } : {}),
    ...(staticMusl
      ? {
          CARGO_ENCODED_RUSTFLAGS: process.env.CARGO_ENCODED_RUSTFLAGS
            ? `${process.env.CARGO_ENCODED_RUSTFLAGS}\x1f-C\x1ftarget-feature=+crt-static`
            : '-C\x1ftarget-feature=+crt-static'
        }
      : {})
  }

  const useTargetFlag = Boolean(target && (platform !== 'darwin' || arch !== process.arch))
  const args = [
    'build',
    '--release',
    '--locked',
    '--manifest-path',
    join(crateRoot, 'Cargo.toml'),
    '--target-dir',
    targetDir,
    ...(useTargetFlag ? ['--target', target] : [])
  ]
  const res = spawnSync('cargo', args, { cwd: crateRoot, env, stdio: 'inherit' })
  if (res.status !== 0) {
    if (optional) {
      console.warn('[native-build] orca-rust-engine build failed; continuing with JS fallback')
      return null
    }
    throw new Error(`orca-rust-engine cargo build failed with status ${res.status ?? 1}`)
  }

  const builtPath = join(targetDir, ...(useTargetFlag ? [target] : []), 'release', binName)
  if (platform === 'win32') {
    const vcImports = findDynamicVcRuntimeImports(readPeImportedDllNames(readFileSync(builtPath)))
    if (vcImports.length > 0) {
      throw new Error(
        `orca-rust-engine.exe dynamically imports VC++ runtime: ${vcImports.join(', ')}`
      )
    }
  }

  copyFileSync(builtPath, resolvedOutput)
  if (platform !== 'win32') {
    chmodSync(resolvedOutput, 0o755)
  }
  if (platform === 'linux') {
    try {
      glibcVerification.verifyLinuxGlibcFloor(dirname(resolvedOutput), { targetArch: arch })
    } catch (error) {
      rmSync(resolvedOutput, { force: true })
      if (optional) {
        const detail = error instanceof Error ? error.message : String(error)
        console.warn(`[native-build] skipping Linux orca-rust-engine above glibc floor: ${detail}`)
        return null
      }
      throw error
    }
  }

  writeFileSync(stamp, fingerprint)
  return resolvedOutput
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const archIndex = process.argv.indexOf('--arch')
  const arch = archIndex === -1 ? process.arch : process.argv[archIndex + 1]
  buildOrcaRustEngine({
    arch,
    optional: process.argv.includes('--optional')
  })
}
