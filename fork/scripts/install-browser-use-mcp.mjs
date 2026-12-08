#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyGatewayServers } from './mcp-gateway.mjs'
import {
  readJsonOrEmpty,
  updateCodexToml,
  updateJsonMcp,
  updateVibeToml
} from './mcp-config-writers.mjs'

function parseArgs(argv) {
  let homeDir = os.homedir()
  let orcaDataDir = null
  let dryRun = false
  let gatewayOnly = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--home' && argv[i + 1]) {
      homeDir = path.resolve(argv[++i])
    } else if (arg === '--orca-data' && argv[i + 1]) {
      orcaDataDir = path.resolve(argv[++i])
    } else if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--gateway-only') {
      gatewayOnly = true
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: install-browser-use-mcp.mjs [--home <dir>] [--orca-data <dir>] [--dry-run] [--gateway-only]'
      )
      process.exit(0)
    }
  }
  return {
    homeDir,
    orcaDataDir:
      orcaDataDir ??
      (process.platform === 'win32'
        ? path.join(process.env.APPDATA ?? path.join(homeDir, 'AppData', 'Roaming'), 'Orca')
        : path.join(homeDir, 'Library', 'Application Support', 'Orca')),
    dryRun,
    gatewayOnly
  }
}

function isExecutable(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK)
    return fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

function findOnPath(name) {
  const pathEnv = process.env.PATH ?? ''
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) {
      continue
    }
    const candidate = path.join(dir, name)
    if (isExecutable(candidate)) {
      return candidate
    }
  }
  return null
}

function discoverBrowserUse(homeDir) {
  const localBin = path.join(homeDir, '.local', 'bin', 'browser-use')
  if (isExecutable(localBin)) {
    return { command: localBin, args: ['--cli-mcp'] }
  }
  const onPath = findOnPath('browser-use')
  if (onPath) {
    return { command: onPath, args: ['--cli-mcp'] }
  }
  return { command: 'uvx', args: ['--from', 'browser-use[cli]', 'browser-use', '--cli-mcp'] }
}

function discoverComputerUse(homeDir) {
  const localBin = path.join(homeDir, '.local', 'bin', 'computer-use-mcp')
  if (isExecutable(localBin)) {
    return { command: localBin, args: ['serve'] }
  }
  return null
}

function extractStringMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const out = {}
  let count = 0
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string') {
      out[k] = v
      count++
    }
  }
  return count > 0 ? out : undefined
}

function discoverDusk(homeDir) {
  const sources = [
    path.join(homeDir, '.claude.json'),
    path.join(homeDir, '.kiro', 'settings', 'mcp.json'),
    path.join(homeDir, '.gemini', 'settings.json'),
    path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json')
  ]
  let fallback = null
  for (const src of sources) {
    if (!fs.existsSync(src)) {
      continue
    }
    try {
      const data = readJsonOrEmpty(src)
      const entry = data.mcpServers?.dusk
      if (!entry || typeof entry !== 'object' || typeof entry.url !== 'string' || !entry.url) {
        continue
      }
      const headers = extractStringMap(entry.headers)
      if (headers) {
        return { url: entry.url, headers }
      }
      fallback ??= { url: entry.url, headers: undefined }
    } catch {
      // Ignore unreadable source configs during discovery.
    }
  }
  if (fallback) {
    return fallback
  }
  if (fs.existsSync('/Applications/Dusk.app')) {
    return { url: 'http://127.0.0.1:8797/mcp', headers: undefined }
  }
  return null
}

function parseDotEnvSimple(filePath) {
  const out = {}
  if (!fs.existsSync(filePath)) {
    return out
  }
  for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const eq = line.indexOf('=')
    if (eq <= 0) {
      continue
    }
    const k = line
      .slice(0, eq)
      .trim()
      .replace(/^export\s+/, '')
    let v = line.slice(eq + 1).trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1)
    }
    out[k] = v
  }
  return out
}

function stageEcosystemRuntime(homeDir, dryRun) {
  const ecoRuntime = path.join(homeDir, '.config', 'orca-ecosystem', 'runtime')
  const repoEco = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'ecosystem')
  const mcpDest = path.join(ecoRuntime, 'orca-hermes-mcp.mjs')
  if (!dryRun && fs.existsSync(repoEco)) {
    fs.mkdirSync(ecoRuntime, { recursive: true, mode: 0o700 })
    for (const f of [
      'orca-openclaw-bridge.mjs',
      'openclaw-bridge-dispatch.mjs',
      'openclaw-whatsapp-adapter.mjs',
      'orca-hermes-mcp.mjs',
      'package.json'
    ]) {
      const src = path.join(repoEco, f)
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(ecoRuntime, f))
        if (f.endsWith('.mjs')) {
          fs.chmodSync(path.join(ecoRuntime, f), 0o755)
        }
      }
    }
  }
  const nodeBin = [
    '/opt/homebrew/opt/node@24/bin/node',
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    process.execPath
  ].find((c) => fs.existsSync(c))
  if (
    fs.existsSync(mcpDest) ||
    (dryRun && fs.existsSync(path.join(repoEco, 'orca-hermes-mcp.mjs')))
  ) {
    return { command: nodeBin || 'node', args: [mcpDest] }
  }
  return null
}

function discoverRikugan(homeDir) {
  const ecoEnv = parseDotEnvSimple(path.join(homeDir, '.config', 'orca-ecosystem', '.env'))
  const hermesEnv = parseDotEnvSimple(path.join(homeDir, '.hermes', '.env'))
  const token = ecoEnv.RIKUGAN_TOKEN || hermesEnv.RIKUGAN_TOKEN || ''
  if (!token && !fs.existsSync(path.join(homeDir, 'MainCodeBase', 'NewERA', 'Rikugan'))) {
    return null
  }
  return {
    url: 'http://127.0.0.1:5680/mcp',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined
  }
}

const LAZY_STDIO_SERVERS = ['rea', 'threejs-devtools']
const RETIRED_DESKTOP_SERVERS = ['playwright', 'browser-use', 'elevenlabs-dusk']

function resolveRustEngineBin(homeDir) {
  const ext = process.platform === 'win32' ? '.exe' : ''
  const candidate = path.join(homeDir, '.orca', 'bin', `orca-rust-engine${ext}`)
  return isExecutable(candidate) ? candidate : null
}

function applyLazyStdioWrappers(filePath, rootKey, homeDir, dryRun) {
  if (!fs.existsSync(filePath)) {
    return []
  }
  const rustBin = resolveRustEngineBin(homeDir)
  const enableLazy = process.env.ORCA_MCP_GATEWAY !== '0' && Boolean(rustBin)
  const data = readJsonOrEmpty(filePath)
  const section =
    data[rootKey] && typeof data[rootKey] === 'object' && !Array.isArray(data[rootKey])
      ? { ...data[rootKey] }
      : null
  if (!section) {
    return []
  }
  const touched = []
  for (const name of LAZY_STDIO_SERVERS) {
    const entry = section[name]
    if (!entry || typeof entry !== 'object' || typeof entry.command !== 'string') {
      continue
    }
    const alreadyWrapped =
      entry.command.includes('orca-rust-engine') &&
      Array.isArray(entry.args) &&
      entry.args[0] === 'mcp-lazy-stdio' &&
      entry.args.length >= 4
    if (enableLazy && !alreadyWrapped) {
      section[name] = {
        ...entry,
        command: rustBin,
        args: ['mcp-lazy-stdio', name, '900', entry.command, ...(entry.args ?? [])]
      }
      touched.push(`${name} (lazy-rust)`)
    } else if (!enableLazy && alreadyWrapped) {
      section[name] = {
        ...entry,
        command: entry.args[3],
        args: entry.args.slice(4)
      }
      touched.push(`${name} (unwrapped)`)
    }
  }
  if (touched.length > 0 && !dryRun) {
    data[rootKey] = section
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  }
  return touched
}

function syncClaudeDesktopConfig(homeDir, servers, dryRun) {
  if (process.platform !== 'darwin') {
    return null
  }
  const desktopFile = path.join(
    homeDir,
    'Library',
    'Application Support',
    'Claude',
    'claude_desktop_config.json'
  )
  if (!fs.existsSync(desktopFile)) {
    return null
  }
  const backupFile = path.join(homeDir, '.config', 'orca-mcp-gateway', 'backup-claude-desktop.json')
  if (!dryRun && !fs.existsSync(backupFile)) {
    fs.mkdirSync(path.dirname(backupFile), { recursive: true })
    fs.copyFileSync(desktopFile, backupFile)
    fs.chmodSync(backupFile, 0o600)
  }
  const proxyBin =
    [path.join(homeDir, '.local', 'bin', 'mcp-proxy'), findOnPath('mcp-proxy')].find(
      (c) => c && isExecutable(c)
    ) ?? null
  const data = readJsonOrEmpty(desktopFile)
  const section =
    data.mcpServers && typeof data.mcpServers === 'object' && !Array.isArray(data.mcpServers)
      ? { ...data.mcpServers }
      : {}
  const touched = []
  for (const retired of RETIRED_DESKTOP_SERVERS) {
    if (section[retired] && process.env.ORCA_MCP_BROWSER_USE !== '1') {
      delete section[retired]
      touched.push(`${retired} (retired)`)
    }
  }
  if (proxyBin) {
    for (const srv of servers) {
      if (srv.kind === 'http' && srv.force && section[srv.name]) {
        section[srv.name] = {
          command: proxyBin,
          args: ['--transport', 'streamablehttp', srv.url]
        }
        touched.push(`${srv.name} (gateway)`)
      }
    }
  }
  if (touched.length > 0 && !dryRun) {
    data.mcpServers = section
    fs.writeFileSync(desktopFile, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  }
  const lazyTouched = applyLazyStdioWrappers(desktopFile, 'mcpServers', homeDir, dryRun)
  return {
    label: 'Claude Desktop (Claude.app)',
    target: desktopFile,
    names: [...touched, ...lazyTouched]
  }
}

function collectExternalServers(homeDir, dryRun) {
  const browserUse = discoverBrowserUse(homeDir)
  const computerUse = discoverComputerUse(homeDir)
  const dusk = discoverDusk(homeDir)
  const orcaHermes = stageEcosystemRuntime(homeDir, dryRun)
  const rikugan = discoverRikugan(homeDir)

  // browser-use is opt-in (2026-12-04): Dusk + chrome-devtools cover browsing. Set ORCA_MCP_BROWSER_USE=1 to sync it again.
  const servers = []
  if (process.env.ORCA_MCP_BROWSER_USE === '1') {
    servers.push({
      kind: 'stdio',
      name: 'browser-use',
      command: browserUse.command,
      args: browserUse.args
    })
  }
  if (computerUse) {
    servers.push({
      kind: 'stdio',
      name: 'background-computer-use',
      command: computerUse.command,
      args: computerUse.args
    })
  }
  if (orcaHermes) {
    servers.push({
      kind: 'stdio',
      name: 'orca-hermes',
      command: orcaHermes.command,
      args: orcaHermes.args
    })
  }
  if (dusk) {
    servers.push({ kind: 'http', name: 'dusk', url: dusk.url, headers: dusk.headers })
  }
  if (rikugan) {
    servers.push({ kind: 'http', name: 'rikugan', url: rikugan.url, headers: rikugan.headers })
  }
  return servers
}

function main() {
  const { homeDir, orcaDataDir, dryRun, gatewayOnly } = parseArgs(process.argv.slice(2))
  // --gateway-only (Windows PC): touch only the shared gateway's servers, nothing Mac-specific.
  const servers = gatewayOnly ? [] : collectExternalServers(homeDir, dryRun)

  // Fork (FORK.md §20): gateway-run servers become its URL; ORCA_MCP_GATEWAY=0 restores their stdio commands.
  applyGatewayServers(servers, homeDir)

  const results = []
  const withEnv = (s, key = 'env') => (s.env ? { [key]: { ...s.env } } : {})
  const claudeStdio = (s) => ({ type: 'stdio', command: s.command, args: s.args, ...withEnv(s) })
  const claudeHttp = (s) => ({
    type: 'http',
    url: s.url,
    ...(s.headers ? { headers: { ...s.headers } } : {})
  })
  const plainStdio = (s) => ({ command: s.command, args: s.args, ...withEnv(s) })
  const plainHttp = (s) => ({
    url: s.url,
    ...(s.headers ? { headers: { ...s.headers } } : {})
  })
  const openCodeStdio = (s) => ({
    type: 'local',
    command: [s.command, ...s.args],
    ...withEnv(s, 'environment'),
    enabled: true
  })
  const openCodeHttp = (s) => ({
    type: 'remote',
    url: s.url,
    ...(s.headers ? { headers: { ...s.headers } } : {}),
    enabled: true
  })

  const claudeMain = path.join(homeDir, '.claude.json')
  results.push({
    label: 'Claude Code',
    target: claudeMain,
    names: updateJsonMcp(claudeMain, {
      rootKey: 'mcpServers',
      stdioBuilder: claudeStdio,
      httpBuilder: claudeHttp,
      servers,
      dryRun
    })
  })

  const profilesRoot = path.join(orcaDataDir, 'claude-profiles')
  if (fs.existsSync(profilesRoot)) {
    for (const entry of fs.readdirSync(profilesRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue
      }
      const profileClaude = path.join(profilesRoot, entry.name, 'home', '.claude.json')
      if (!fs.existsSync(profileClaude)) {
        continue
      }
      results.push({
        label: `Claude Code (profile ${entry.name})`,
        target: profileClaude,
        names: updateJsonMcp(profileClaude, {
          rootKey: 'mcpServers',
          stdioBuilder: claudeStdio,
          httpBuilder: claudeHttp,
          servers,
          dryRun
        })
      })
    }
  }

  const codexFile = path.join(homeDir, '.codex', 'config.toml')
  results.push({
    label: 'Codex',
    target: codexFile,
    names: updateCodexToml(codexFile, servers, dryRun)
  })

  const kiroFile = path.join(homeDir, '.kiro', 'settings', 'mcp.json')
  results.push({
    label: 'Kiro',
    target: kiroFile,
    names: updateJsonMcp(kiroFile, {
      rootKey: 'mcpServers',
      stdioBuilder: plainStdio,
      httpBuilder: plainHttp,
      servers,
      dryRun
    })
  })

  const agyMcpFile = path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json')
  results.push({
    label: 'Antigravity (mcp_config)',
    target: agyMcpFile,
    names: updateJsonMcp(agyMcpFile, {
      rootKey: 'mcpServers',
      stdioBuilder: plainStdio,
      httpBuilder: plainHttp,
      servers,
      dryRun
    })
  })

  const geminiSettingsFile = path.join(homeDir, '.gemini', 'settings.json')
  results.push({
    label: 'Antigravity (gemini settings)',
    target: geminiSettingsFile,
    names: updateJsonMcp(geminiSettingsFile, {
      rootKey: 'mcpServers',
      stdioBuilder: plainStdio,
      httpBuilder: claudeHttp,
      servers,
      dryRun
    })
  })

  const vibeFile = path.join(homeDir, '.vibe', 'config.toml')
  results.push({
    label: 'Mistral Vibe',
    target: vibeFile,
    names: updateVibeToml(vibeFile, servers, dryRun)
  })

  const openCodeFile = path.join(homeDir, '.config', 'opencode', 'opencode.json')
  results.push({
    label: 'OpenCode',
    target: openCodeFile,
    names: updateJsonMcp(openCodeFile, {
      rootKey: 'mcp',
      stdioBuilder: openCodeStdio,
      httpBuilder: openCodeHttp,
      servers,
      dryRun
    })
  })

  for (const jsonTarget of [claudeMain, kiroFile, agyMcpFile, geminiSettingsFile]) {
    applyLazyStdioWrappers(jsonTarget, 'mcpServers', homeDir, dryRun)
  }

  const desktopRes = syncClaudeDesktopConfig(homeDir, servers, dryRun)
  if (desktopRes && desktopRes.names.length > 0) {
    results.push(desktopRes)
  }

  const prefix = dryRun ? '[dry-run] ' : ''
  console.log(`${prefix}Configured external browser/computer-use MCP servers:`)
  for (const { label, target, names } of results) {
    console.log(`  - ${label} (${target}): ${names.join(', ')}`)
  }
}

main()
