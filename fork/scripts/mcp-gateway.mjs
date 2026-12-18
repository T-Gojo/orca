#!/usr/bin/env node
// Fork (FORK.md §20): one shared copy of each stdio MCP server for every agent CLI, and a public
// subset at https://me-mcp-mac.tp9.top behind Cloudflare Access OAuth. Plan and runbook:
// rapidOrangeCom/tp9/MCP-GATEWAY.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const HOME = os.homedir()
const PORT = 5697
const PUBLIC_HOST = 'me-mcp-mac.tp9.top'
const GATEWAY_DIR = path.join(HOME, '.config', 'orca-mcp-gateway')
export const GATEWAY_SERVERS_FILE = path.join(GATEWAY_DIR, 'servers.json')
const AGENTS_DIR = path.join(HOME, 'Library', 'LaunchAgents')
const GATEWAY_LABEL = 'com.thunder.mcp-gateway'
const TUNNEL_LABEL = 'com.thunder.mcp-gateway.tunnel'
const WINDOWS_TASK = 'OrcaMcpGateway'
const IS_WINDOWS = process.platform === 'win32'
/** Present while a gateway service is installed; the CLI installer switches configs only then. */
const serviceMarker = (homeDir) => path.join(homeDir, '.config', 'orca-mcp-gateway', 'service')
const RO_DIR = path.join(HOME, '.config', 'rapidorange')
const TUNNEL_NAME = 'mcp-mac'
const TUNNEL_TOKEN_FILE = path.join(RO_DIR, 'mcp-mac-tunnel-token')
const TUNNEL_RUNNER = path.join(RO_DIR, 'run-mcp-mac-tunnel.sh')
const ACCESS_APP_NAME = 'MCP gateway (Mac)'
const OWNER_POLICY_NAME = 'YouTube Hub owner'
const ORACLE_PUBLIC_HOST = 'me-mcp.tp9.top'
const ORACLE_TUNNEL_NAME = 'mcp-oracle'
const ORACLE_TUNNEL_TOKEN_FILE = path.join(RO_DIR, 'mcp-oracle-tunnel-token')
const ORACLE_ACCESS_APP_NAME = 'MCP gateway (Oracle)'
const ORACLE_PUBLIC = ['context7', 'shadcn', 'onejourney']

// Stateless enough to share one process across sessions; per-session servers stay out.
const SHARED = [
  'context7',
  'gflow',
  'mac-agent',
  'shadcn',
  'a11y',
  'kiln',
  'mobilebuildmcp',
  'onejourney',
  'open-pencil',
  'flow-music',
  'flow-direct',
  'gflow-dusk',
  'flowmusic-dusk',
  'kaggle-blender',
  'colab-gpu',
  'jobboardagent',
  'linkedin-direct',
  'naukri-direct',
  'pc-agent',
  'blender-mcp',
  'effectcraft',
  'ffmpeg-mcp',
  'cozyclay',
  'explainer-video',
  // Windows PC control from the Mac (2026-12-19): MacWinShare Fleet shell/files/GPU, Orca computer-use on the
  // PC's desktop, and the PC's Dusk browser through the com.thunder.pc-dusk-tunnel LaunchAgent.
  'mws-fleet',
  'pc-computer-use',
  'dusk-pc'
]
// Written into every agent CLI's config even where the CLI did not list them before.
const SYNC_TO_ALL = ['mws-fleet', 'pc-computer-use', 'dusk-pc']
// Reachable from the internet: none of their tools run code on the Mac/PC or change accounts.
const PUBLIC = [
  'context7',
  'kaggle-blender',
  'colab-gpu',
  'flow-music',
  'flow-direct',
  'gflow-dusk',
  'flowmusic-dusk',
  'jobboardagent'
]
const OAUTH_REDIRECTS = [
  'https://chatgpt.com/*',
  'https://chat.openai.com/*',
  'https://claude.ai/*',
  'https://claude.com/*',
  'https://chat.mistral.ai/*',
  'https://console.mistral.ai/*'
]

export function gatewayUrl(name) {
  return `http://127.0.0.1:${PORT}/servers/${name}/mcp`
}

/** For the cross-CLI installer: each gateway server becomes its URL in every tool that already lists it. */
export function applyGatewayServers(servers, homeDir = HOME) {
  const serversFile = path.join(homeDir, '.config', 'orca-mcp-gateway', 'servers.json')
  const gateway = readJson(serversFile, { mcpServers: {} }).mcpServers ?? {}
  const on = process.env.ORCA_MCP_GATEWAY !== '0' && fs.existsSync(serviceMarker(homeDir))
  for (const [name, def] of Object.entries(gateway)) {
    const own = servers.findIndex((s) => s.name === name)
    if (own !== -1) {
      servers.splice(own, 1)
    }
    servers.push(
      on
        ? {
            kind: 'http',
            name,
            url: gatewayUrl(name),
            force: true,
            onlyIfPresent: own === -1 && !SYNC_TO_ALL.includes(name)
          }
        : { kind: 'stdio', name, ...def, onlyIfPresent: own === -1 && !SYNC_TO_ALL.includes(name) }
    )
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writePrivate(file, text, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, { mode })
  fs.chmodSync(file, mode)
}

function which(bin) {
  if (IS_WINDOWS) {
    const hits = execFileSync('where.exe', [bin], { encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean)
    return hits.find((h) => h.toLowerCase().endsWith('.exe')) ?? hits[0]
  }
  return execFileSync('/bin/zsh', ['-lc', `command -v ${bin}`], { encoding: 'utf8' }).trim()
}

function powershell(script) {
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: 'inherit'
  })
}

/** Windows: a scheduled task (S4U, not elevated, no window) that starts at logon and restarts on failure. */
function installWindowsTask(proxy, args) {
  const log = path.join(HOME, '.config', 'orca-mcp-gateway', 'gateway.log')
  const ps = (v) => `'${String(v).replace(/'/g, "''")}'`
  const cmdLine = `/c ""${proxy}" ${args.join(' ')} > "${log}" 2>&1"`
  // A local account: SSH sessions report USERDOMAIN=WORKGROUP, which doesn't resolve.
  const user = os.userInfo().username
  powershell(
    [
      `$a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ${ps(cmdLine)} -WorkingDirectory ${ps(HOME)}`,
      `$t = New-ScheduledTaskTrigger -AtLogOn -User ${ps(user)}`,
      `$p = New-ScheduledTaskPrincipal -UserId ${ps(user)} -LogonType S4U -RunLevel Limited`,
      '$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew',
      `Stop-ScheduledTask -TaskName ${WINDOWS_TASK} -ErrorAction SilentlyContinue`,
      `Register-ScheduledTask -TaskName ${WINDOWS_TASK} -Action $a -Trigger $t -Principal $p -Settings $s -Force | Out-Null`,
      `Start-ScheduledTask -TaskName ${WINDOWS_TASK}`
    ].join('; ')
  )
}

function launchctl(args, { quiet = false } = {}) {
  try {
    execFileSync('launchctl', args, { stdio: quiet ? 'ignore' : 'inherit' })
    return true
  } catch {
    return false
  }
}

function reloadAgent(label, plist) {
  const domain = `gui/${process.getuid()}`
  launchctl(['bootout', `${domain}/${label}`], { quiet: true })
  // bootout returns before the old job is gone; bootstrapping too early fails with "Input/output error".
  for (let attempt = 0; attempt < 20; attempt++) {
    if (launchctl(['bootstrap', domain, plist], { quiet: true })) {
      return
    }
    execFileSync('/bin/sleep', ['0.5'])
  }
  throw new Error(`launchctl bootstrap failed for ${label}`)
}

function plistXml(label, programArgs, logName, env) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const envXml = env
    ? `  <key>EnvironmentVariables</key>\n  <dict>\n${Object.entries(env)
        .map(([k, v]) => `    <key>${esc(k)}</key>\n    <string>${esc(v)}</string>`)
        .join('\n')}\n  </dict>\n`
    : ''
  const log = path.join(HOME, 'Library', 'Logs', logName)
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
${programArgs.map((a) => `    <string>${esc(a)}</string>`).join('\n')}
  </array>
${envXml}  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${log}</string>
  <key>StandardErrorPath</key>
  <string>${log}</string>
</dict>
</plist>
`
}

function unwrapLazyStdioDef(src) {
  if (
    src &&
    typeof src.command === 'string' &&
    src.command.includes('orca-rust-engine') &&
    Array.isArray(src.args) &&
    src.args[0] === 'mcp-lazy-stdio' &&
    src.args.length >= 4
  ) {
    return {
      command: src.args[3],
      args: src.args.slice(4),
      ...(src.env ? { env: src.env } : {})
    }
  }
  return {
    command: src.command,
    args: src.args ?? [],
    ...(src.env ? { env: src.env } : {})
  }
}

/** Source definitions: the gateway's own list wins (once a CLI points at the gateway, its stdio entry is gone). */
function collectServerDefs() {
  const existing = readJson(GATEWAY_SERVERS_FILE, { mcpServers: {} }).mcpServers ?? {}
  const claude = readJson(path.join(HOME, '.claude.json'), {}).mcpServers ?? {}
  const agy =
    readJson(path.join(HOME, '.gemini', 'antigravity', 'mcp_config.json'), {}).mcpServers ?? {}
  const defs = {}
  for (const name of SHARED) {
    const src =
      [claude[name], agy[name]].find(
        (entry) => entry && (entry.type ?? 'stdio') === 'stdio' && entry.command
      ) ?? null
    if (src) {
      defs[name] = unwrapLazyStdioDef(src)
    } else if (existing[name]) {
      defs[name] = unwrapLazyStdioDef(existing[name])
    }
  }
  return defs
}

function install() {
  const defs = collectServerDefs()
  if (Object.keys(defs).length === 0) {
    throw new Error('No shareable stdio servers found in ~/.claude.json')
  }
  writePrivate(GATEWAY_SERVERS_FILE, `${JSON.stringify({ mcpServers: defs }, null, 2)}\n`)
  const proxy = which('mcp-proxy')
  const args = [
    '--host',
    '127.0.0.1',
    '--port',
    String(PORT),
    '--pass-environment',
    '--named-server-config',
    GATEWAY_SERVERS_FILE,
    ...(IS_WINDOWS ? [] : ['--allowed-host', PUBLIC_HOST])
  ]
  if (IS_WINDOWS) {
    installWindowsTask(proxy, args)
    writePrivate(serviceMarker(HOME), `${WINDOWS_TASK}\n`)
    reportInstalled(defs)
    return
  }
  const plist = path.join(AGENTS_DIR, `${GATEWAY_LABEL}.plist`)
  fs.writeFileSync(
    plist,
    plistXml(GATEWAY_LABEL, [proxy, ...args], 'mcp-gateway.log', {
      HOME,
      NODE_OPTIONS: '--max-old-space-size=192',
      PATH: `/opt/homebrew/opt/node@24/bin:/opt/homebrew/bin:${HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`
    })
  )
  reloadAgent(GATEWAY_LABEL, plist)
  writePrivate(serviceMarker(HOME), `${GATEWAY_LABEL}\n`)
  reportInstalled(defs)
}

function reportInstalled(defs) {
  console.log(`Gateway on 127.0.0.1:${PORT} serving: ${Object.keys(defs).join(', ')}`)
  const missing = SHARED.filter((n) => !defs[n])
  if (missing.length) {
    console.log(`Not found in ~/.claude.json (skipped): ${missing.join(', ')}`)
  }
}

function uninstall() {
  fs.rmSync(serviceMarker(HOME), { force: true })
  if (IS_WINDOWS) {
    powershell(
      `Stop-ScheduledTask -TaskName ${WINDOWS_TASK} -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName ${WINDOWS_TASK} -Confirm:$false -ErrorAction SilentlyContinue`
    )
  }
  for (const label of IS_WINDOWS ? [] : [TUNNEL_LABEL, GATEWAY_LABEL]) {
    launchctl(['bootout', `gui/${process.getuid()}/${label}`], { quiet: true })
    fs.rmSync(path.join(AGENTS_DIR, `${label}.plist`), { force: true })
  }
  console.log(
    `Stopped. ${GATEWAY_SERVERS_FILE} is kept so ORCA_MCP_GATEWAY=0 fork.sh mcp can restore stdio entries.`
  )
}

async function cf(method, urlPath, body) {
  const token = fs.readFileSync(path.join(RO_DIR, 'cloudflare-api-token'), 'utf8').trim()
  const res = await fetch(`https://api.cloudflare.com/client/v4${urlPath}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  const data = await res.json()
  if (!data.success) {
    throw new Error(`${method} ${urlPath}: ${JSON.stringify(data.errors)}`)
  }
  return data.result
}

async function provisionCloudflareMcpTunnel({
  publicHost,
  accessAppName,
  tunnelName,
  publicServers,
  tokenFile,
  dnsComment
}) {
  const [account] = await cf('GET', '/accounts')
  const acct = `/accounts/${account.id}`
  const [zone] = await cf('GET', '/zones?name=tp9.top')
  const org = await cf('GET', `${acct}/access/organizations`)
  const teamName = org.auth_domain.replace(/\.cloudflareaccess\.com$/, '')

  const policy = (await cf('GET', `${acct}/access/policies`)).find(
    (p) => p.name === OWNER_POLICY_NAME
  )
  if (!policy) {
    throw new Error(`Reusable Access policy "${OWNER_POLICY_NAME}" not found`)
  }
  const appBody = {
    name: accessAppName,
    type: 'self_hosted',
    domain: publicHost,
    session_duration: '24h',
    app_launcher_visible: false,
    policies: [{ id: policy.id, precedence: 1 }],
    oauth_configuration: {
      enabled: true,
      dynamic_client_registration: {
        enabled: true,
        allow_any_on_localhost: true,
        allow_any_on_loopback: true,
        allowed_uris: OAUTH_REDIRECTS
      },
      grant: { access_token_lifetime: '15m', session_duration: '168h' }
    }
  }
  const apps = await cf('GET', `${acct}/access/apps`)
  let app = apps.find((a) => a.name === accessAppName)
  app = app
    ? await cf('PUT', `${acct}/access/apps/${app.id}`, { ...app, ...appBody })
    : await cf('POST', `${acct}/access/apps`, appBody)
  console.log(`Access app "${accessAppName}" ready on ${publicHost} (managed OAuth on)`)

  const tunnels = await cf('GET', `${acct}/cfd_tunnel?is_deleted=false&name=${tunnelName}`)
  let tun = tunnels[0]
  if (!tun) {
    tun = await cf('POST', `${acct}/cfd_tunnel`, { name: tunnelName, config_src: 'cloudflare' })
    console.log(`Created tunnel ${tunnelName} (${tun.id})`)
  }
  const pathRe = `^/servers/(${publicServers.map((n) => n.replace(/[-]/g, '\\-')).join('|')})/`
  await cf('PUT', `${acct}/cfd_tunnel/${tun.id}/configurations`, {
    config: {
      ingress: [
        {
          hostname: publicHost,
          path: pathRe,
          service: `http://127.0.0.1:${PORT}`,
          originRequest: { access: { required: true, teamName, audTag: [app.aud] } }
        },
        { service: 'http_status:404' }
      ]
    }
  })
  const token = await cf('GET', `${acct}/cfd_tunnel/${tun.id}/token`)
  writePrivate(tokenFile, `${token}\n`)
  console.log(`Tunnel ${tunnelName} (${tun.id}) ingress set: ${publicServers.join(', ')}`)

  const cname = `${tun.id}.cfargotunnel.com`
  const records = await cf('GET', `/zones/${zone.id}/dns_records?name=${publicHost}`)
  const record = {
    type: 'CNAME',
    name: publicHost,
    content: cname,
    proxied: true,
    comment: dnsComment
  }
  await (records[0]
    ? cf('PUT', `/zones/${zone.id}/dns_records/${records[0].id}`, record)
    : cf('POST', `/zones/${zone.id}/dns_records`, record))
  console.log(`DNS ${publicHost} → ${cname}`)
  return { tunnelId: tun.id, aud: app.aud }
}

async function tunnel() {
  if (IS_WINDOWS) {
    throw new Error(
      'The public address runs from the Mac only (rapidOrangeCom/tp9/MCP-GATEWAY.md).'
    )
  }
  await provisionCloudflareMcpTunnel({
    publicHost: PUBLIC_HOST,
    accessAppName: ACCESS_APP_NAME,
    tunnelName: TUNNEL_NAME,
    publicServers: PUBLIC,
    tokenFile: TUNNEL_TOKEN_FILE,
    dnsComment: 'me · shared MCP gateway · mac (rapidOrangeCom/tp9/MCP-GATEWAY.md)'
  })

  writePrivate(
    TUNNEL_RUNNER,
    `#!/bin/zsh\nset -euo pipefail\nexport TUNNEL_TOKEN="$(cat "$HOME/.config/rapidorange/mcp-mac-tunnel-token")"\nexec "${which('cloudflared')}" --config /dev/null tunnel --no-autoupdate run\n`,
    0o700
  )
  const plist = path.join(AGENTS_DIR, `${TUNNEL_LABEL}.plist`)
  fs.writeFileSync(plist, plistXml(TUNNEL_LABEL, [TUNNEL_RUNNER], 'mcp-gateway-tunnel.log'))
  reloadAgent(TUNNEL_LABEL, plist)
  console.log(`Connector running (${TUNNEL_LABEL})`)
}

async function oracleTunnel() {
  if (IS_WINDOWS) {
    throw new Error('Provision me-mcp.tp9.top from the Mac where cloudflare-api-token lives.')
  }
  const res = await provisionCloudflareMcpTunnel({
    publicHost: ORACLE_PUBLIC_HOST,
    accessAppName: ORACLE_ACCESS_APP_NAME,
    tunnelName: ORACLE_TUNNEL_NAME,
    publicServers: ORACLE_PUBLIC,
    tokenFile: ORACLE_TUNNEL_TOKEN_FILE,
    dnsComment: 'me · shared MCP gateway · oracle mumbai (rapidOrangeCom/tp9/MCP-GATEWAY.md)'
  })
  console.log(
    `Oracle connector token written to ${ORACLE_TUNNEL_TOKEN_FILE} (tunnel ${res.tunnelId})`
  )
}

function status() {
  if (IS_WINDOWS) {
    powershell(`(Get-ScheduledTask -TaskName ${WINDOWS_TASK} -ErrorAction SilentlyContinue).State`)
  }
  for (const label of IS_WINDOWS ? [] : [GATEWAY_LABEL, TUNNEL_LABEL]) {
    const ok = launchctl(['print', `gui/${process.getuid()}/${label}`], { quiet: true })
    console.log(`${label}: ${ok ? 'loaded' : 'not loaded'}`)
  }
  console.log(
    `servers: ${Object.keys(readJson(GATEWAY_SERVERS_FILE, { mcpServers: {} }).mcpServers).join(', ')}`
  )
  console.log(
    `public: ${PUBLIC.map((n) => `https://${PUBLIC_HOST}/servers/${n}/mcp`).join('\n        ')}`
  )
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename
if (isMain) {
  const cmd = process.argv[2]
  const run = { install, uninstall, tunnel, 'oracle-tunnel': oracleTunnel, status }[cmd]
  if (!run) {
    console.error('usage: mcp-gateway.mjs {install|uninstall|tunnel|oracle-tunnel|status}')
    process.exit(2)
  }
  Promise.resolve(run()).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
