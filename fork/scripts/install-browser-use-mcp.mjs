#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyGatewayServers } from './mcp-gateway.mjs'

function parseArgs(argv) {
  let homeDir = os.homedir()
  let orcaDataDir = null
  let dryRun = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--home' && argv[i + 1]) {
      homeDir = path.resolve(argv[++i])
    } else if (arg === '--orca-data' && argv[i + 1]) {
      orcaDataDir = path.resolve(argv[++i])
    } else if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: install-browser-use-mcp.mjs [--home <dir>] [--orca-data <dir>] [--dry-run]'
      )
      process.exit(0)
    }
  }
  return {
    homeDir,
    orcaDataDir: orcaDataDir ?? path.join(homeDir, 'Library', 'Application Support', 'Orca'),
    dryRun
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

function readJsonOrEmpty(filePath) {
  if (!fs.existsSync(filePath)) {
    return {}
  }
  const raw = fs.readFileSync(filePath, 'utf8').trim()
  if (!raw) {
    return {}
  }
  const parsed = JSON.parse(raw)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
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

function resolveWriteTarget(filePath) {
  try {
    const stat = fs.lstatSync(filePath)
    if (stat.isSymbolicLink()) {
      try {
        return fs.realpathSync(filePath)
      } catch {
        return path.resolve(path.dirname(filePath), fs.readlinkSync(filePath))
      }
    }
  } catch {
    // File does not exist yet.
  }
  return filePath
}

function writeText(filePath, text, dryRun) {
  if (dryRun) {
    return
  }
  const target = resolveWriteTarget(filePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, text, 'utf8')
}

function tomlString(value) {
  return JSON.stringify(String(value))
}

function tomlKey(key) {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key)
}

function tomlInlineTable(map) {
  return `{ ${Object.entries(map)
    .map(([k, v]) => `${tomlKey(k)} = ${tomlString(v)}`)
    .join(', ')} }`
}

/** skip: a gateway server this tool doesn't list; preserve: keep a user's own http entry. */
function existingAction(srv, present) {
  if (srv.onlyIfPresent && !present) {
    return 'skip'
  }
  return srv.kind === 'http' && present && !srv.force ? 'preserve' : 'write'
}

function tomlStringArray(items) {
  return `[${items.map(tomlString).join(', ')}]`
}

function trimTrailingBlankLines(lines) {
  const out = [...lines]
  while (out.length > 0 && out.at(-1)?.trim() === '') {
    out.pop()
  }
  return out
}

function splitInputLines(filePath) {
  const raw = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
  const rawLines = raw === '' ? [] : raw.replace(/\r\n/g, '\n').split('\n')
  if (rawLines.length > 0 && rawLines.at(-1) === '') {
    rawLines.pop()
  }
  return rawLines
}

function joinBlocks(preamble, blocks) {
  const outLines = [...preamble]
  for (const block of blocks) {
    if (outLines.length > 0 && outLines.at(-1)?.trim() !== '') {
      outLines.push('')
    }
    outLines.push(...block.lines)
  }
  return `${trimTrailingBlankLines(outLines).join('\n')}\n`
}

function updateJsonMcp(filePath, { rootKey, stdioBuilder, httpBuilder, servers, dryRun }) {
  const data = readJsonOrEmpty(filePath)
  const section =
    data[rootKey] && typeof data[rootKey] === 'object' && !Array.isArray(data[rootKey])
      ? { ...data[rootKey] }
      : {}
  const statuses = []
  for (const srv of servers) {
    const action = existingAction(srv, Boolean(section[srv.name]))
    if (action === 'write') {
      section[srv.name] = srv.kind === 'stdio' ? stdioBuilder(srv) : httpBuilder(srv)
    }
    if (action !== 'skip') {
      statuses.push(action === 'preserve' ? `${srv.name} (preserved)` : srv.name)
    }
  }
  data[rootKey] = section
  writeText(filePath, `${JSON.stringify(data, null, 2)}\n`, dryRun)
  return statuses
}

function codexTableServerName(headerLine) {
  const m = headerLine.match(
    /^\s*\[\s*mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\.|\s*\])/
  )
  return m ? (m[1] ?? m[2] ?? m[3]) : null
}

function formatCodexBlock(srv) {
  const tableKey = tomlKey(srv.name)
  if (srv.kind === 'stdio') {
    return [
      `[mcp_servers.${tableKey}]`,
      `command = ${tomlString(srv.command)}`,
      `args = ${tomlStringArray(srv.args)}`,
      ...(srv.env ? [`env = ${tomlInlineTable(srv.env)}`] : [])
    ]
  }
  const lines = [`[mcp_servers.${tableKey}]`, `url = ${tomlString(srv.url)}`]
  if (srv.headers) {
    lines.push(`http_headers = ${tomlInlineTable(srv.headers)}`)
  }
  return lines
}

function updateCodexToml(filePath, servers, dryRun) {
  const rawLines = splitInputLines(filePath)
  const preamble = []
  const sections = []
  let current = null
  for (const line of rawLines) {
    if (/^\s*\[/.test(line)) {
      current = { header: line, lines: [line] }
      sections.push(current)
    } else if (current) {
      current.lines.push(line)
    } else {
      preamble.push(line)
    }
  }

  const statuses = []
  for (const srv of servers) {
    const matchIndices = []
    for (let i = 0; i < sections.length; i++) {
      if (codexTableServerName(sections[i].header) === srv.name) {
        matchIndices.push(i)
      }
    }
    const action = existingAction(srv, matchIndices.length > 0)
    if (action !== 'write') {
      statuses.push(...(action === 'preserve' ? [`${srv.name} (preserved)`] : []))
      continue
    }
    const blockLines = formatCodexBlock(srv)
    if (matchIndices.length > 0) {
      const firstIdx = matchIndices[0]
      sections[firstIdx] = { header: blockLines[0], lines: [...blockLines, ''] }
      for (let j = matchIndices.length - 1; j >= 1; j--) {
        sections.splice(matchIndices[j], 1)
      }
    } else {
      sections.push({ header: blockLines[0], lines: [...blockLines, ''] })
    }
    statuses.push(srv.name)
  }

  writeText(filePath, joinBlocks(preamble, sections), dryRun)
  return statuses
}

function formatVibeBlock(srv) {
  if (srv.kind === 'stdio') {
    return [
      '[[mcp_servers]]',
      `name = ${tomlString(srv.name)}`,
      'transport = "stdio"',
      `command = ${tomlString(srv.command)}`,
      `args = ${tomlStringArray(srv.args)}`
    ]
  }
  const lines = [
    '[[mcp_servers]]',
    `name = ${tomlString(srv.name)}`,
    'transport = "http"',
    `url = ${tomlString(srv.url)}`
  ]
  if (srv.headers) {
    lines.push('', '[mcp_servers.auth]', 'type = "static"', '', '[mcp_servers.auth.headers]')
    for (const [k, v] of Object.entries(srv.headers)) {
      lines.push(`${tomlKey(k)} = ${tomlString(v)}`)
    }
  }
  return lines
}

function extractVibeServerName(lines) {
  for (let i = 1; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i])) {
      break
    }
    const m = lines[i].match(/^\s*name\s*=\s*(?:"([^"]+)"|'([^']+)')/)
    if (m) {
      return m[1] ?? m[2]
    }
  }
  return null
}

function updateVibeToml(filePath, servers, dryRun) {
  const rawLines = splitInputLines(filePath)
  const preamble = []
  const blocks = []
  let current = null
  for (const line of rawLines) {
    const isMcpArray = /^\s*\[\[\s*mcp_servers\s*\]\]\s*(#.*)?$/.test(line)
    const isMcpSubtable = /^\s*\[\s*mcp_servers\./.test(line)
    const isAnyHeader = /^\s*\[/.test(line)
    if (isMcpArray) {
      current = { isMcp: true, lines: [line] }
      blocks.push(current)
    } else if (isMcpSubtable && current?.isMcp) {
      current.lines.push(line)
    } else if (isAnyHeader) {
      current = { isMcp: false, lines: [line] }
      blocks.push(current)
    } else if (current) {
      current.lines.push(line)
    } else {
      preamble.push(line)
    }
  }

  const statuses = []
  for (const srv of servers) {
    const idx = blocks.findIndex((b) => b.isMcp && extractVibeServerName(b.lines) === srv.name)
    const action = existingAction(srv, idx !== -1)
    if (action !== 'write') {
      statuses.push(...(action === 'preserve' ? [`${srv.name} (preserved)`] : []))
      continue
    }
    const blockLines = formatVibeBlock(srv)
    if (idx !== -1) {
      blocks[idx] = { isMcp: true, lines: [...blockLines, ''] }
    } else {
      blocks.push({ isMcp: true, lines: [...blockLines, ''] })
    }
    statuses.push(srv.name)
  }

  writeText(filePath, joinBlocks(preamble, blocks), dryRun)
  return statuses
}

function main() {
  const { homeDir, orcaDataDir, dryRun } = parseArgs(process.argv.slice(2))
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

  const prefix = dryRun ? '[dry-run] ' : ''
  console.log(`${prefix}Configured external browser/computer-use MCP servers:`)
  for (const { label, target, names } of results) {
    console.log(`  - ${label} (${target}): ${names.join(', ')}`)
  }
}

main()
