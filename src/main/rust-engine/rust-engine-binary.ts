import { access, constants } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { runProcess } from '@orca/process-host'

// Fork: cross-platform native Rust accelerator binary lookup and runner (Electron-free for workers/daemon).

const ENGINE_BINARY_NAME =
  process.platform === 'win32' ? 'orca-rust-engine.exe' : 'orca-rust-engine'

let resolvedBinaryPromise: Promise<string | null> | null = null

function candidateBinaryPaths(): string[] {
  const candidates: string[] = []
  const envOverride = process.env.ORCA_RUST_ENGINE_BIN?.trim()
  if (envOverride) {
    candidates.push(envOverride)
  }
  const resourcesPath =
    'resourcesPath' in process && typeof process.resourcesPath === 'string'
      ? process.resourcesPath
      : undefined
  if (resourcesPath) {
    if (process.platform === 'darwin') {
      candidates.push(join(resourcesPath, '..', 'MacOS', ENGINE_BINARY_NAME))
    }
    candidates.push(join(resourcesPath, 'bin', ENGINE_BINARY_NAME))
  }
  if (process.execPath) {
    candidates.push(join(dirname(process.execPath), ENGINE_BINARY_NAME))
  }
  const platformArch = `${process.platform}-${process.arch}`
  let cursor = __dirname
  for (let depth = 0; depth < 6; depth += 1) {
    candidates.push(
      join(cursor, 'native', 'orca-rust-engine', '.build', platformArch, ENGINE_BINARY_NAME),
      join(cursor, 'native', 'orca-rust-engine', 'target', 'release', ENGINE_BINARY_NAME)
    )
    const parent = resolve(cursor, '..')
    if (parent === cursor) {
      break
    }
    cursor = parent
  }
  return [...new Set(candidates)]
}

async function probeRustEngineBinary(): Promise<string | null> {
  const mode = process.platform === 'win32' ? constants.F_OK : constants.X_OK
  for (const candidate of candidateBinaryPaths()) {
    try {
      await access(candidate, mode)
      return candidate
    } catch {
      // Try next location.
    }
  }
  return null
}

export function resolveRustEngineBinaryPath(): Promise<string | null> {
  resolvedBinaryPromise ??= probeRustEngineBinary()
  return resolvedBinaryPromise
}

export async function runRustEngine(
  args: string[],
  options: { timeoutMs?: number; maxOutputBytes?: number; stdin?: string } = {}
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean } | null> {
  const program = await resolveRustEngineBinaryPath()
  if (!program) {
    return null
  }
  return runProcess({
    program,
    args,
    input: options.stdin,
    timeoutMs: options.timeoutMs ?? 5_000,
    maxOutputBytes: options.maxOutputBytes ?? 16 * 1024 * 1024
  })
}

export async function readWindowsStartTimesViaRustEngine(
  pids: readonly number[]
): Promise<Map<number, number> | null> {
  if (process.platform !== 'win32' || pids.length === 0) {
    return null
  }
  const res = await runRustEngine(['process-metrics'], { timeoutMs: 3_000 }).catch(() => null)
  if (!res || res.code !== 0 || res.timedOut || !res.stdout) {
    return null
  }
  const wanted = new Set(pids)
  const found = new Map<number, number>()
  for (const line of res.stdout.split('\n')) {
    const parts = line.trim().split('\t')
    const pid = Number(parts[0])
    const createdMs = Number(parts[5])
    if (wanted.has(pid) && Number.isFinite(createdMs) && createdMs > 0) {
      found.set(pid, Math.round(createdMs))
    }
  }
  return found
}
