// Fork (FORK.md §23): installs the session peers hook and skill on Windows (run with node from the repo).
// Claude Code and Codex: a UserPromptSubmit group; Antigravity: an `orca-session-peers` bundle in hooks.json.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repo = path.resolve(import.meta.dirname, '..', '..')
const home = os.homedir()
const hookDir = path.join(home, '.orca', 'fork-hooks')
const hook = path.join(hookDir, 'orca-session-peers.ps1')
fs.mkdirSync(hookDir, { recursive: true })
fs.copyFileSync(path.join(repo, 'fork', 'hooks', 'orca-session-peers.ps1'), hook)
const command = (agent) =>
  `powershell -NoProfile -ExecutionPolicy Bypass -File "${hook}" -Agent ${agent}`

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}
function mergePromptHook(file, agent) {
  const settings = readJson(file)
  const hooks = (settings.hooks ??= {})
  const kept = (hooks.UserPromptSubmit ?? []).filter(
    (group) => !(group.hooks ?? []).some((h) => String(h.command).includes('orca-session-peers'))
  )
  kept.push({ hooks: [{ type: 'command', command: command(agent), timeout: 10 }] })
  hooks.UserPromptSubmit = kept
  writeJson(file, settings)
  console.log(`Installed session peers hook in ${file}`)
}

mergePromptHook(
  path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json'),
  'claude'
)
mergePromptHook(path.join(home, '.codex', 'hooks.json'), 'codex')
const agyFile = path.join(home, '.gemini', 'config', 'hooks.json')
const agy = readJson(agyFile)
agy['orca-session-peers'] = {
  PreInvocation: [{ type: 'command', command: command('antigravity'), timeout: 10 }]
}
writeJson(agyFile, agy)
console.log(`Installed session peers hook in ${agyFile}`)

const skill = path.join(repo, 'fork', 'skills', 'session-peers')
for (const dir of [
  '.claude',
  '.codex',
  '.kiro',
  '.gemini',
  path.join('.config', 'opencode'),
  '.vibe'
]) {
  const target = path.join(home, dir, 'skills', 'session-peers')
  fs.mkdirSync(target, { recursive: true })
  fs.cpSync(skill, target, { recursive: true })
}
console.log('Installed skill session-peers')
