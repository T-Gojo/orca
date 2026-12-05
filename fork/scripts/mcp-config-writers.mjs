// MCP server entries in each agent CLI's config: Claude Code / Kiro / Antigravity / Gemini / OpenCode (JSON),
// Codex and Mistral Vibe (TOML). Used by install-browser-use-mcp.mjs (fork.sh mcp) and mcp-gateway.mjs.
import fs from 'node:fs'
import path from 'node:path'

export function readJsonOrEmpty(filePath) {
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

export function updateJsonMcp(filePath, { rootKey, stdioBuilder, httpBuilder, servers, dryRun }) {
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
  // A tool this machine doesn't have gets no new config file.
  if (statuses.length > 0 || fs.existsSync(filePath)) {
    writeText(filePath, `${JSON.stringify(data, null, 2)}\n`, dryRun)
  }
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

export function updateCodexToml(filePath, servers, dryRun) {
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

  // A tool this machine doesn't have gets no new config file.
  if (statuses.length > 0 || fs.existsSync(filePath)) {
    writeText(filePath, joinBlocks(preamble, sections), dryRun)
  }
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

export function updateVibeToml(filePath, servers, dryRun) {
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

  // A tool this machine doesn't have gets no new config file.
  if (statuses.length > 0 || fs.existsSync(filePath)) {
    writeText(filePath, joinBlocks(preamble, blocks), dryRun)
  }
  return statuses
}
