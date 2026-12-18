# Shared MCP Gateway Reference (Oracle Mumbai, Mac & Windows PC)

Last updated: 2026-12-18 · Canonical cross-repo runbook: `rapidOrangeCom/tp9/MCP-GATEWAY.md` · Fork summary: [FORK.md](../FORK.md) §20 & §21

## Live Endpoints

| Tier                         | URL                                             | Auth                                                             | Servers                                                                                                                            | Availability                        |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **24/7 Oracle Mumbai Hub**   | `https://me-mcp.tp9.top/servers/<name>/mcp`     | Cloudflare Access OAuth (`MCP gateway (Oracle)`, owner-only DCR) | `context7` (2 tools), `shadcn` (7 tools), `onejourney` (17 tools)                                                                  | **24/7** (even when MacBook sleeps) |
| **Mac Public Subset**        | `https://me-mcp-mac.tp9.top/servers/<name>/mcp` | Cloudflare Access OAuth (`MCP gateway (Mac)`, owner-only DCR)    | `context7`, `kaggle-blender`, `colab-gpu`, `flow-music`, `flow-direct`, `gflow-dusk`, `flowmusic-dusk`, `jobboardagent`            | While MacBook is awake              |
| **Mac Local Shared Gateway** | `http://127.0.0.1:5697/servers/<name>/mcp`      | Loopback only (`127.0.0.1`)                                      | 22 shared servers (see table below)                                                                                                | Local Mac CLIs & `Claude.app`       |
| **Windows PC Local Gateway** | `http://127.0.0.1:5697/servers/<name>/mcp`      | Loopback only (`127.0.0.1`)                                      | 9 shared servers (`gflow`, `mac-agent`, `a11y`, `kiln`, `flow-music`, `flow-direct`, `kaggle-blender`, `colab-gpu`, `blender-mcp`) | Local `DESKTOP-26MMIGB` CLIs        |

## Oracle Mumbai Deployment (`https://me-mcp.tp9.top`)

- **Host:** `141.148.202.139` (`scanpass-bridge-a1` / `raj-a1-main`, SSH: `ssh ubuntu@141.148.202.139`)
- **Install root & config:** `/opt/mcp-gateway/{servers.json,package.json,bin/mcp-proxy,node_modules,python,uv-tools}`
- **Writable state home:** `/var/lib/mcp-gateway`
- **Node runtime:** `/opt/jumpbump-node/bin` (`NODE_OPTIONS=--max-old-space-size=768`)
- **Systemd services:**
  - `mcp-gateway.service` — `User=mcpgateway`, `MemoryMax=3G` (measured ~270 MB RSS), `NoNewPrivileges=true`, `ProtectSystem=strict`, `ProtectHome=true`, `PrivateTmp=true`, bound to `127.0.0.1:5697` with `--allowed-host me-mcp.tp9.top`
  - `cloudflared-mcp-oracle.service` — `User=cloudflared`, token `/etc/cloudflared/mcp-oracle-token`, tunnel `mcp-oracle` (`5cbe3680-60ec-4306-b68d-274d7693e19c`)
- **Cloudflare DNS & Access:**
  - Proxied `CNAME me-mcp.tp9.top → 5cbe3680-60ec-4306-b68d-274d7693e19c.cfargotunnel.com`
  - Access app `"MCP gateway (Oracle)"` with reusable policy `"YouTube Hub owner"` and managed OAuth + dynamic client registration
  - Ingress strictly allowlists `/servers/context7/...`, `/servers/shadcn/...`, and `/servers/onejourney/...` (every other path returns `404`); `cloudflared` validates `Cf-Access-Jwt-Assertion` on every request
- **Verified working (2026-12-08):**
  - `https://me-mcp.tp9.top/servers/context7/mcp` — `HTTP 200` on `initialize` (2 tools)
  - `https://me-mcp.tp9.top/servers/shadcn/mcp` — `HTTP 200` on `initialize` (7 tools)
  - `https://me-mcp.tp9.top/servers/onejourney/mcp` — `HTTP 200` on `initialize` (17 tools)
  - External unauthenticated requests return `HTTP/2 401` with `WWW-Authenticate: Bearer realm="OAuth"` and `.well-known/cloudflare-access-protected-resource` metadata

## Server Placement Matrix

| Server                                                        | Oracle (`me-mcp.tp9.top`) | Mac Local (`:5697`)             | Mac Public (`me-mcp-mac.tp9.top`) | Notes                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------- | ------------------------- | ------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `context7`                                                    | yes                       | yes                             | yes                               | Stateless read-only library docs                                                                                                                                                                                                                                      |
| `shadcn`                                                      | yes                       | yes                             | no                                | Stateless shadcn/ui component registry                                                                                                                                                                                                                                |
| `onejourney`                                                  | yes                       | yes                             | no                                | Stateless travel/flights/trains/hotels search                                                                                                                                                                                                                         |
| `kaggle-blender`, `colab-gpu`                                 | no                        | yes                             | yes                               | Cloud GPU jobs; upload/download tools read/write local Mac files                                                                                                                                                                                                      |
| `flow-music`, `flow-direct`, `gflow-dusk`, `flowmusic-dusk`   | no                        | yes                             | yes                               | Google Flow media generation (local Dusk/Flow auth & SSD outputs)                                                                                                                                                                                                     |
| `jobboardagent`                                               | no                        | yes                             | yes                               | Career brain backed by local Mac files                                                                                                                                                                                                                                |
| `a11y`, `kiln`, `mobilebuildmcp`, `open-pencil`               | no                        | yes                             | no                                | Local Mac dev/UI/iOS simulator/design tools                                                                                                                                                                                                                           |
| `linkedin-direct`, `naukri-direct`, `pc-agent`, `blender-mcp` | no                        | yes                             | no                                | Private local auth, remote execution, or live Blender (`rust-blender-mcp` v0.5.7)                                                                                                                                                                                     |
| `effectcraft`, `ffmpeg-mcp`, `cozyclay`, `explainer-video`    | no                        | yes                             | no                                | Local SSD video/3D/motion MCPs (added 2026-12-18; Mac Local only)                                                                                                                                                                                                     |
| `mws-fleet`, `pc-computer-use`, `dusk-pc`                     | no                        | yes                             | no                                | Windows PC control from the Mac (added 2026-12-19): MacWinShare Fleet shell/files/GPU, Orca computer-use on the PC desktop, the PC's Dusk browser via `com.thunder.pc-dusk-tunnel`. Execute code on the PC, so never public; `SYNC_TO_ALL` writes them into every CLI |
| `rea`, `threejs-devtools`                                     | no                        | lazy stdio                      | no                                | Wrapped via `orca-rust-engine mcp-lazy-stdio` (~5 MB dormant, 15m idle reap)                                                                                                                                                                                          |
| `background-computer-use`, `chrome-devtools`, `serena`        | no                        | per-session stdio               | no                                | Per-session GUI / browser / workspace state                                                                                                                                                                                                                           |
| `dusk`, `rikugan`                                             | no                        | already HTTP (`:8797`, `:5680`) | no                                | Persistent local HTTP servers; stay private                                                                                                                                                                                                                           |

## Scripts & Operations

- **Provisioning script:** [fork/scripts/mcp-gateway.mjs](./scripts/mcp-gateway.mjs)
  - `node fork/scripts/mcp-gateway.mjs install` — install/refresh local shared gateway (`127.0.0.1:5697`)
  - `node fork/scripts/mcp-gateway.mjs oracle-tunnel` — provision/update `me-mcp.tp9.top` Cloudflare tunnel & Access app
  - `node fork/scripts/mcp-gateway.mjs tunnel` — provision/update `me-mcp-mac.tp9.top` Cloudflare tunnel & Access app
  - `node fork/scripts/mcp-gateway.mjs status` — inspect gateway state
- **CLI & Desktop config sync:** `config/scripts/fork.sh mcp` (Mac) / `node fork\scripts\install-browser-use-mcp.mjs --gateway-only` (Windows PC)
- **Restart & check Oracle hub:**
  ```bash
  ssh ubuntu@141.148.202.139 'sudo systemctl restart mcp-gateway.service cloudflared-mcp-oracle.service'
  ssh ubuntu@141.148.202.139 'systemctl is-active mcp-gateway.service cloudflared-mcp-oracle.service'
  curl -sS -i https://me-mcp.tp9.top/servers/context7/mcp | head -n 10
  ```
