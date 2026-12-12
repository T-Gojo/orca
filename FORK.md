# Orca personal fork

This repository is a personal fork of [stablyai/orca](https://github.com/stablyai/orca) (`upstream`),
kept at `T-Gojo/orca` (`origin`). All fork work lives on `main`. There are no other long-lived branches.

**Upstream cutoff / last reviewed commit:** `82e701285e37` (`2026-12-01`, stored in `fork/UPSTREAM_CUTOFF`).
Going forward, instead of doing full `git merge upstream/main` merges, this fork tracks upstream manually every
2–3 days via `config/scripts/fork.sh upstream-check` and selectively cherry-picks or re-implements only the
upstream features and fixes we want natively on `main`.

This file is the source of truth for what the fork changes and why. Update it in the same commit as any new
fork change or upstream port.

## Workflow

| Command                                 | What it does                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `config/scripts/fork.sh upstream-check` | Fetch `upstream` and list all commits since `fork/UPSTREAM_CUTOFF` for manual selective review/porting.                                        |
| `config/scripts/fork.sh build`          | Package `dist/mac-arm64/Orca.app` from the checkout, versioned `<next upstream patch>-custom.<date>.g<sha>`.                                   |
| `config/scripts/fork.sh install`        | Replace `/Applications/Orca.app` (quit Orca first), delete staging copy, refresh Dock, and run `skills`, `hooks`, and `mcp`.                   |
| `config/scripts/fork.sh skills`         | Install `fork/skills/*` (`agent-delegation`, `external-browser-mcp`) to all 6 CLI homes and ensure Vibe `skill_paths`.                         |
| `config/scripts/fork.sh hooks`          | Install `~/.orca/bin/orca-rust-engine` and `fork/hooks/orca-auto-delegation.sh` for Claude Code, Codex, and Kiro.                              |
| `config/scripts/fork.sh mcp`            | Upgrade `browser-use[cli]` and configure `browser-use`, `background-computer-use`, `dusk`, `rikugan`, and `orca-hermes` MCP across all 6 CLIs. |
| `config/scripts/fork.sh ecosystem`      | Control or sync the Unified Ecosystem (`up`, `down`, `status`, `sync`, `ask`, `review`, `learn`).                                              |
| `config/scripts/fork.sh mobile-build`   | Run `expo prebuild` and Gradle `assembleRelease` (`arm64-v8a` by default; `ORCA_ANDROID_ARCHS=all` for all ABIs).                              |
| `config/scripts/fork.sh mobile-install` | Install the built Android APK over wireless/USB ADB (`--serial <id>`, `--remove-old` to uninstall legacy `com.stably.orca.mobile`).            |
| `config/scripts/fork.sh dev`            | Run `pnpm dev` side by side with the installed app.                                                                                            |
| `config/scripts/fork.sh sync`           | Legacy full merge (`git merge upstream/main`); only use if explicitly choosing to re-sync full history instead of selective porting.           |

- Use Node 24: `export PATH=/opt/homebrew/opt/node@24/bin:$PATH` before `pnpm` or `git commit` (hooks fail on newer Node).
- Run `pnpm check:changed --base=origin/main --maxWorkers=2 --timeout=120` (or `--base=$(cat fork/UPSTREAM_CUTOFF)` for full fork diff) before every push.
- **Signing:** builds are signed with the stable local identity "Orca Fork Local Signing", kept in
  `~/Library/Application Support/orca-fork/signing`. macOS keys Screen Recording and Accessibility grants
  to that signature. Never switch back to ad-hoc signing, or every install asks for the permissions again.
- **Official app backup:** the first install over an official Orca saves it to
  `~/Library/Application Support/orca-fork/backups.noindex/Orca-official.app`. Spotlight skips that
  folder, so only one Orca shows up in search.

## Fork features

Each feature lists its own files first, then the upstream files it hooks into.

### 1. Multiple accounts for Kiro (like Claude Code and Codex)

kiro-cli keeps a single login in `~/Library/Application Support/kiro-cli/data.sqlite3`. Orca saves a snapshot
of that login for each account and swaps it in to switch accounts.

- **Saved logins:** each account's `auth_kv` and `state` rows are stored in an encrypted vault (`userData/kiro-accounts/vault`).
- **Switching:** writes the rows back with compare-and-swap (`BEGIN IMMEDIATE`).
- **Identity:** the account comes from `getUsageLimits` `userInfo`, falling back to `kiro-cli whoami`.
- **Inactive accounts:** their tokens are refreshed through AWS SSO OIDC.
- **Files:** `src/main/kiro/*`, `src/main/foreign-sqlite-readers/readers/kiro-cli-login.ts`, `src/main/foreign-sqlite-readers/kiro-cli-login-result.ts`,
  `src/main/rate-limits/kiro-account-usage-probe.ts`, `src/main/runtime/rpc/methods/accounts/kiro-accounts.ts`,
  `src/shared/kiro-account-types.ts`, `src/shared/rpc-contract/kiro-accounts-params.ts`,
  `src/renderer/src/components/settings/accounts/providers/KiroAccountsSection.tsx`, `src/renderer/src/lib/kiro-launch-accounts.ts`.
- **Hooks into:** the foreign-sqlite reader protocol, dispatch, client and spawn files, `provider-account-services.ts`,
  `rpc/methods/rpc-method-registry.ts`, `AccountsPane.tsx`.

### 2. Per-account Antigravity usage and switching

- **Saved accounts:** each one's quota is read without switching, by running agy against a private file-login home.
- **Files:** `src/main/rate-limits/antigravity-account-usage-probe.ts`, `src/main/rate-limits/saved-account-usage.ts`,
  `src/renderer/src/lib/antigravity-launch-accounts.ts`, `src/renderer/src/lib/single-login-launch-accounts.ts`.

- **Bridge Hub import:** Settings → Accounts → Antigravity → **Import from Bridge Hub** saves the agy accounts that
  Bridge Hub (`openai-base-bridge`) keeps in `~/Library/Application Support/openai-base-windsurf-bridge/auth/antigravity-cli-accounts.json`.
  Already-saved accounts (same refresh token or email) are skipped. Files: `src/main/antigravity/bridge-hub-antigravity-accounts.ts` (+ test),
  `importLogins` in `ForkAntigravityAccountService` (`native-account-fork-service.ts`), the button's hook `use-bridge-hub-antigravity-import.ts`, and `accounts.antigravityImportBridgeHub`, which stays **last** in
  `ANTIGRAVITY_ACCOUNT_METHODS`. The chat sign-in tests pick methods by index.
- **Fork subclass:** the fork's Antigravity account methods (Bridge Hub import, saved-login reads, launch-follows-agy) live in
  `ForkAntigravityAccountService`, which `native-account-host.ts` creates. Upstream's `native-account-service.ts` only
  changes `private` to `protected` on the members it uses, so merges of that file stay small.
- **Launches follow agy:** Bridge Hub and `agy /logout` switch agy's single login behind Orca's back. Before a launch,
  `prepareForLaunch` now moves Orca's selection to the saved account agy is signed in to (or clears it for an unsaved
  login, and skips stale `antigravity-keyring-unavailable` fallback markers) instead of refusing with
  "The native Antigravity account changed". Isolated worker/chat launches (`ORCA_ACCOUNT_HOME`,
  `ORCA_DELEGATION_WORKER=1`, `GEMINI_HOME`, `AGY_ACCOUNT`, custom `HOME`/`USERPROFILE`, or `SSH_CONNECTION`)
  return immediately in `native-account-launch.ts` (`native-account-launch.test.ts`) instead of throwing
  "This agy launch uses a different credential authority from the selected Antigravity account."

- **Switch reliability (2026-12):** `selectAccount` retries once when a running agy refreshes its token mid-switch
  ("changed during selection"); the launch picker always calls Select (a stale "current" row no longer skips the switch);
  the pre-switch usage collection waits at most 2.5 s (it keeps running after); the renderer's Select timeout is 45 s; a keyring/credential error reading the account list now shows a toast instead
  of the picker silently disappearing.

### 3. Account choice when launching agents

- **New-tab "+" menu (new picker):** the agent setup panel has an **Account** row, rendered by the launch footer.
  - Claude and Codex pin the chosen account for terminal launches.
  - Mistral Vibe pins the chosen account's saved API key into the terminal too (FORK.md section 10).
  - Kiro and Antigravity switch their single login first, so the choice also applies to chats.
- **Files:** `src/renderer/src/components/agent/AgentLaunchAccountChoice.tsx`, `src/renderer/src/components/tab-bar/agent-row-launch-accounts.tsx`,
  `src/renderer/src/components/tab-bar/AccountLaunchRow.tsx`.
- **Hooks into:**
  - `AgentLaunchSetupFooter.tsx` renders the row and wraps `onLaunch`.
  - `AgentLaunchSetupPanel.tsx` passes `launchAccountId` into the draft.
  - `AgentPickerDraft.launchAccountId` lives in `src/shared/agent-launch/picker/agent-launch-picker.ts`.
  - `QuickLaunchButton.tsx` is gone upstream; the launch menu (`src/renderer/src/components/agent/launch-menu/AgentMenuItems.tsx`)
    reads `draft.launchAccountId` now.
  - `launch-agent-in-new-tab.ts` applies the pin.
- **Hand off to another agent:** the hand-off dialog's **Account** select (`ContinuationAccountSelect.tsx`) lists saved
  accounts for every multi-account agent on this computer. Claude/Codex pin it for terminal hand-offs; Antigravity and
  Kiro switch their single login first (`prepare()`), for chat and terminal hand-offs alike. Mistral Vibe
  joins the pin side there: its accounts pin terminal hand-offs, read from the vault RPC
  (`mistral-launch-accounts.ts`).
- **Import rule:** `AgentLaunchAccountChoice.tsx` must not import `AgentLaunchPickerMenu.tsx`. That import is circular
  and breaks the picker tests' mocks.

### 4. Antigravity chats sign in with the saved agy account — now upstream's own

Upstream's "run every chat on agy" rework (merged 2026-12) removed Orca's managed ACP server and its
separate chat token file: every Antigravity chat now runs `agy acp --login` on agy's own home with
agy's own Google login, so chats always sign in with the saved agy account natively. The fork's
`seedAntigravityChatLogin` (`antigravity-chat-seeded-login.ts`, `antigravity-acp-runtime.ts`) is
therefore retired. No fork files remain here; if a future upstream merge reintroduces a split chat
login, rebuild the seeding from FORK.md history (`git log -- fork/FORK.md`).

### 5. Usage tracking: every session, every account, history kept

- **All sessions, not only Orca's:** Claude, Codex, OpenCode and Muse usage defaults to **All sessions** and **All time**.
  Their `initialScope` and `initialRange` are `'all'` in `usage-provider-slices.ts`.
- **History never shrinks:** when a transcript or rollout disappears, its counted usage is kept. That covers Claude's
  30-day cleanup, Codex archiving and removed accounts.
  - Where: `scanClaudeUsageFiles` (`src/main/claude-usage/scanner.ts`) and `scanCodexUsageFiles`
    (`src/main/codex-usage/scanner.ts`) keep a vanished file's projection.
  - Exception: a live fork that reclaimed every one of its dedupe or event keys already counts that usage, so the
    vanished file is dropped instead of double counting.
  - Tests: `source-cache-write-retention.test.ts` and `scanner-history-retention.test.ts` ("keeps a deleted rollout's usage as
    history"; the legacy-copy case expects 32 tokens and 5 events). Upstream deleted `scanner-paths.test.ts` with the rest of
    its low-value scanner suite; the fork's history cases live on in the fork-owned `scanner-history-retention.test.ts`. The
    old `reuse` sidecar flag is gone (upstream's schema-7 `unchangedSourceCache` owns retention now).
- **Removing a Codex account** runs the usage collection first (`accounts.removeCodex` wiring in
  `src/main/ipc/accounts/codex-accounts.ts` via the shared hook `src/main/usage/account-switch-usage-hook.ts`).
- **Per-account ledger:** `src/main/usage/account-usage-*` keeps per-account totals for Claude, Codex, OpenCode, Kiro, Mistral
  (Vibe) and Antigravity. It only grows; removed accounts are kept and labelled **Removed**.
- **Kiro and Antigravity tokens:** estimated from their session logs and IDE conversation steps
  (`kiro-cli-session-usage.ts`, `antigravity-session-usage.ts`, `antigravity-ide-usage.ts`).
- **Mistral tokens:** real cumulative counters from the Vibe session journals, never estimated
  (`vibe-session-usage.ts`, section 10).

### 6. Usage Analytics UI

- **One filter for every view:** `UsageFilterBar.tsx` and `use-usage-filters.ts` show a single **Range**
  (7d/30d/90d/All time) and **Sessions** (All sessions / Orca workspaces) in the Usage Analytics header.
  - Changing it sets every provider slice at once, so the Overview, each agent's page and the Accounts list always agree.
  - Kiro and Antigravity show only Range, because their logs have no workspace.
  - Each agent page's own filter menu was removed. `filterSections` is optional in `UsageTrackingPaneShell.tsx`.
- **Full-width Stats page:** `isFullWidthStatsPane` in `settings-view-model.ts` gives the Stats section `max-w-none`
  (`settings-page-renderer.tsx`).
- **Minimized by default:**
  - Provider cards (`ProviderUsageRow` in `usage-overview-sections.tsx`) show one summary line with a chevron for details.
  - Each agent's group in the Accounts list (`ProviderAccountGroup` in `UsageAccountsSection.tsx`) shows its totals and
    expands to list accounts.
- **Accounts list:**
  - Grouped by agent, busiest first, with aligned token and cost/credits columns. Usage is full width, with Plan limits below.
  - Rows recorded before account tracking are labelled **Earlier usage** and sort last.

### 7. Status bar and terminals

- **Status bar:** shows usage rows for every saved account (`SavedAccountUsageRows.tsx`, `UsageRosterPanel.tsx`,
  `use-status-bar-controller.ts`). Mistral Vibe's saved accounts ride the same saved-accounts path
  (`mistralAccounts` in the controller → `usage-roster-saved-accounts.tsx`), one row per account (FORK.md §10).
- **Terminals:** Claude and Codex terminals can open on a chosen account. The pin env lives in
  `src/shared/agent-terminal-account-pin.ts`; the spawn-side hooks are `claude-accounts/claude-terminal-account-pin.ts`,
  `codex-accounts/runtime-home/routing/runtime-home-service-launch.ts` and `codex/configuration/homes/codex-pane-account-registry*`,
  plus the right-click "Change account" menu in `ChangeAccountMenuItems.tsx`.

### 8. Cross-agent delegation (Claude → Antigravity, Kiro, Codex, Mistral Vibe, OpenCode) with usage-aware accounts

A coordinator agent (usually Claude Code in an Orca terminal) hands self-contained tasks to other
agents as Orca orchestration workers, on whichever saved account has usage left, then verifies the
result. It builds on upstream's `orca orchestration` (workers, `worker_done`, `send`, retries).

- **`worker-start --account <id|email|system|auto>`** (agents: claude, codex, antigravity, kiro,
  mistral-vibe, opencode;
  existing workspaces only, not `--on`/`--terminal`/`new-child`/`new-top-level`):
  - claude/codex: the existing per-terminal pin env (`ORCA_PIN_CLAUDE_ACCOUNT` /
    `ORCA_PIN_CODEX_ACCOUNT`).
  - mistral-vibe: same pin-mode idea, env instead of overlay — the saved account's API key is injected
    as `MISTRAL_API_KEY`, which mistral-vibe ranks above `$VIBE_HOME/.env` and the keychain, so parallel
    workers on different accounts are isolated with no overlay home (and no Windows refusal). `system`
    injects nothing: the machine default key (env, `.env`, keychain) wins. `ORCA_DELEGATION_WORKER=1`
    is added for mistral workers like every other agent.
  - opencode: upstream's managed data accounts are the accounts (FORK.md §11) — the worker env carries
    `ORCA_DATA_ACCOUNT_ID=<id>`, upstream's own per-launch store request, which the pty host-env
    assembly turns into that account's XDG overlay (`ManagedDataAccountService.environmentForAccount`).
    `system` asks for the machine's own store (`ORCA_DATA_ACCOUNT_ID=system`), which matters when a
    saved account is active: without it the active account's overlay would apply. Env only, so
    Windows is fine. See §11 for the accounts, rows and pins.
  - antigravity/kiro keep ONE machine-wide login, so a worker gets a private `HOME` overlay
    (`userData/delegation-homes/<agent>/<accountId>/home`): symlinks (or directory junctions + file copies on
    Windows) to every entry of the real home except the agent's login location, which holds that account's
    saved login — agy: `.gemini/antigravity-cli/antigravity-oauth-token` (written via `writeCredentialFileAtomic`)
    plus `SSH_CONNECTION` (and `USERPROFILE` on Windows) so agy uses the file login instead of the keychain/CredMan;
    kiro: a copy of `Library/Application Support/kiro-cli/data.sqlite3` with the account's login rows (Kiro `--account`
    remains POSIX-only; Antigravity `--account` works on macOS, Linux, and Windows). Verified: parallel accounts work
    and the shared login and Bridge Hub rotation are never touched. Tokens the agent refreshes are written back to Orca's
    vault on the next start.
  - `auto` refreshes usage and picks the least-used account under the threshold; the worker is
    forced to terminal mode (chats sign in their own way).
- **`orca delegation usage | route | preferences`**: per-account used % for every delegation agent
  (from the rate-limit service, including inactive saved accounts), a router that applies
  preferences and prints the worker-start flags plus fallbacks, and the preferences file
  `userData/orca-delegation.json` (`agentOrder`, `models`, `maxUsedPercent`, `kinds`, `profiles`, `autoDelegation`; defaults
  written on first use).
  - mistral-vibe rows: one per saved account (label = the whoami customer short form, matched by it
    for `--account <email>` semantics), used % and the `monthly` reset from the billing probe
    (`rateLimits.mistralAccounts`), plus a `system` row only when the machine's own key matches no
    saved account (unread usage, no env injected). Profile tier `standard` like kiro. Preferences
    files saved before mistral-vibe keep their own `agentOrder`: add `"mistral-vibe"` to it (or delete
    `agentOrder`) to delegate to it; its profile tier merges in on read.
  - opencode rows: one per saved managed account (label = its saved display name, matched by it for
    `--account <name>`), used % per window from the per-account probe (`rateLimits.openCodeAccounts`,
    FORK.md §11), plus a `system` row only when the machine store's own Go key matches no saved
    account's key (unread usage). Profile tier `standard`; `agentOrder` behaves like mistral-vibe's.
- **Auto-delegation (on by default):** `fork/hooks/orca-auto-delegation.sh` is a `UserPromptSubmit`
  hook for every coordinator CLI (Claude Code `~/.claude/settings.json`, Codex `~/.codex/hooks.json`,
  Kiro `~/.kiro/hooks/orca-auto-delegation.json`, Mistral Vibe's `pre_agent` in `~/.vibe/hooks.toml`;
  registered by `fork.sh install` or
  `fork.sh hooks`, next to Orca's own hook entries, which Orca's installer leaves alone). In an Orca
  terminal it adds the **usage brief** (`orca delegation advice`) to every prompt: the coordinator's
  own 5h/weekly usage and pace (when it would run out before reset, or how much of its own quota
  resets unused), each worker agent's tier and best two accounts with reset clocks and "resets
  unused" share, and the best light and strong route. The coordinator (Claude Opus) makes the call
  per task with the skill's judgment guide; the numbers are computed, the decision is not rule-based.
  - Pace (`delegation-pace.ts`): from each window's reset time and length (5h, 7d, 30d), the share
    an even pace would have used by now minus the share used is what "resets unused"; the average
    rate since the window started projects when it runs out. Windows resetting within 20 minutes
    count as nothing at risk; a reading older than its reset counts as a fresh window.
  - Routing (`delegation-route.ts`): agents at or above the task's `--tier` (preferences `profiles`:
    antigravity light, kiro, mistral-vibe and opencode standard, codex and claude strong), quota that resets unused first, then
    usable share; exact tier and preferred order break near-ties. A Claude Code session's own
    account (from `CLAUDE_CONFIG_DIR` = `claude-profiles/<id>`) is never offered; the user's other
    Claude accounts are strong workers.
  - Cost: the brief is about 1,000 characters; when nothing changed materially (shares to 5%) since
    the session's last brief within 30 minutes, the CLI prints a one-line note instead (`--session`,
    keys in `$TMPDIR/orca-delegation-brief`). Stale readings trigger a throttled background refresh,
    so a prompt never waits on usage probes.
  - Kiro's live login: kiro-cli is often switched to an account Orca has not saved. When its current
    login is not a saved account, the table adds it as `kiro` `system` (usage from `rateLimits.kiro`,
    plan plus active bonus credits; email from a background `kiro-cli whoami`, kept per login), and
    workers run on it with `--account system` (no overlay).
  - Silent outside Orca, for workers (`ORCA_DELEGATION_WORKER=1` from `--account`, or a session whose
    first prompt was a dispatch brief), with `ORCA_AUTO_DELEGATION=off`, or with
    `autoDelegation.enabled: false`.
  - No separate router model: a small fast model (e.g. a Cloudflare Workers AI Flash-class model)
    would add an API key, network latency on every prompt and a weaker judge than the coordinator
    already in the loop; the coordinator gets the numbers instead.
- **Waking the coordinator:** the skill has the coordinator run `orchestration check --run <id>
  --types worker_done,... --wait` as a background command, so Claude Code's own background-task
  notification wakes it. The other CLIs have no background-command notification, so there the wait
  is a foreground `check` once per turn (the skill's per-CLI section covers it). Upstream's pane
  wake-up (typing a note into the coordinator's prompt) did not
  fire in the hidden dev test window, where CLI-created terminals are "orphaned" (no UI tab); the
  background wait does not depend on it.
- **Skill:** `fork/skills/agent-delegation/SKILL.md`, installed to every coordinator CLI's skills dir
  (see the next bullets) by `fork.sh install` (or `fork.sh skills`). Kept out of upstream's
  bundled-skill generator on purpose.
- **Every CLI can coordinate (double-sided kits):** `fork.sh skills`/`hooks`/`install` install the
  delegation kit for all six CLIs, so any of them can be the coordinator, not just Claude Code:
  - **codex:** hook group merged into Orca-managed `~/.codex/hooks.json` `UserPromptSubmit`
    (`ORCA_DELEGATION_AGENT=codex /bin/sh ~/.codex/hooks/orca-auto-delegation.sh`, timeout 8; the
    stdout enters developer context) + skill in `~/.codex/skills`.
  - **kiro:** standalone `~/.kiro/hooks/orca-auto-delegation.json`, mirroring Orca's own
    `orca-agent-status.json` entry shape (`UserPromptSubmit` trigger, pane guard, `-f/-r/-x` checks,
    stdin drain fallback; `ORCA_DELEGATION_AGENT=kiro`) + skill in `~/.kiro/skills`.
  - **vibe:** a `pre_agent` `[[hooks]]` table (`match = "main"`, timeout 8) in its own
    `# >>> orca-auto-delegation (fork.sh) >>>` marker block of `$VIBE_HOME/hooks.toml` (replaced in
    place, else appended; refuses a file with an inline `hooks = [...]`), running
    `~/.vibe/hooks/orca-auto-delegation.sh` with `ORCA_DELEGATION_AGENT=mistral-vibe`. Vibe treats any
    non-JSON stdout as a failed hook, so for that agent the script wraps the brief as
    `{"hook_specific_output":{"additional_context":…}}` (awk JSON escaping). Verified 2026-12-02 on
    Vibe 3.1.5: the model quoted a codeword from the wrapped brief. Skill in `~/.vibe/skills`.
  - **antigravity / opencode:** skill only — their per-prompt hook paths are UNCONFIRMED, so
    they coordinate (foreground wait per the skill) but get no automatic usage brief: agy's
    PreInvocation stdout injection is unverified (skill in `~/.gemini/skills`, one of
    `AGY_HOME_SKILL_FOLDERS`); opencode's v2 plugin hook is unconfirmed (skill in
    `~/.config/opencode/skills`).
  - The hook itself is agent-generic: `--agent "${ORCA_DELEGATION_AGENT:-claude}"`, and a payload
    with no `session_id` (codex/kiro) keys the brief and worker marker by `ORCA_PANE_KEY` instead.
    `fork.sh` functions: `install_fork_hooks` (claude merge unchanged, codex merge, kiro file),
    `install_fork_skills` (six homes), `merge_user_prompt_submit` (shared filter-and-append node
    helper), `ensure_vibe_skill_paths`.
  - **Merge gotchas:** `~/.codex/hooks.json` is Orca-managed — the merge drops only groups whose
    command contains `orca-auto-delegation` and re-appends ours, so Orca's groups keep their array
    positions and their positional `hooks.state` trust entries (`user_prompt_submit:0:0` in
    `~/.codex/config.toml`) stay valid. Our new group's `trusted_hash` is NOT script-computable
    (the hash format does not reproduce locally from any candidate encoding), so codex shows its
    one-time trust prompt on the first prompt after install — documented, not scripted. Kiro V2
    default agent caveat: on Kiro's V2 engine the built-in default agent has no global hook config
    (Orca patches user-owned agent files), so the standalone hooks file only reaches agents that
    load `~/.kiro/hooks/*.json` — same limitation Orca's own kiro hook has. Vibe does not autoload
    `~/.vibe/skills`: `ensure_vibe_skill_paths` appends top-level `skill_paths = ["~/.vibe/skills"]`
    to `~/.vibe/config.toml` only when absent (verified top-level array key via `vibe config schema`),
    inserted before the first `[table]` header so it cannot land inside a table.
- **Files:** `src/main/delegation/*` (preferences, usage, route, advice, overlay home, account env,
  service, worker-account), `fork/hooks/orca-auto-delegation.sh`, `src/main/runtime/rpc/methods/delegation/delegation-methods.ts`,
  `src/shared/delegation/delegation-types.ts`, `src/shared/rpc-contract/delegation-params.ts`,
  `src/cli/delegation/delegation-handlers.ts`, `src/cli/specs/delegation.ts`.
- **macOS `login` resets HOME:** Orca starts shells through `/usr/bin/login`
  (`src/main/providers/shell-launch/macos/tcc-login-shell.ts`), which resets `HOME`. The worker env also carries
  `ORCA_ACCOUNT_HOME`, and the login trampoline exports it as `HOME` when set (one fork line in `tcc-login-shell.ts`).
  Linux shells get `HOME` directly.
- **Verified end to end (2026-11-21, dev instance):** two Antigravity workers on two saved accounts in parallel
  (by id and by email), a Kiro worker with `--account auto` and a Codex worker with `--account system` all
  reported `worker_done`. The machine-wide agy login was unchanged, and each overlay token was refreshed by
  its own run. Kiro still asks "Trust this workspace?" once per new folder; trust lives in `~/.kiro`, which the
  overlay shares, so trust a folder in kiro once and workers inherit it.
- **Hooks into upstream:** `account` in `orchestration-worker-start-params.ts`;
  `resolveWorkerStartAccount` + `workerAccountMode` in `worker-start-method.ts`;
  `workerAccountEnv` in `start/placement/worker-start-agent-placement.ts` (upstream moved the placement files);
  `accountEnv` in `createExistingWorktreeWorkerTerminal` (`start/placement/worker-placement-topology.ts`);
  `--account` in the CLI worker-start handler and spec; `DELEGATION_METHODS` in `rpc-method-registry.ts`; the
  `delegation` handler group and specs index.
- **max-lines gate:** upstream keeps `worker-start-method.ts` at the 300-line gate, so the fork's hooks only fit
  because the upstream question-link glue (`questionLink`/`linkedParams`/`withLink` in `startWorker`) moved into
  `bindWorkerQuestion` in `start/worker-question-link.ts` (marked `// Fork:`). On the next merge, if upstream adds
  lines to `startWorker`, move more of it into helpers instead of growing the fork hooks. The same applies to
  `antigravity-accounts.ts`: the Bridge Hub method lives in the fork-owned
  `src/main/runtime/rpc/methods/accounts/antigravity-import-bridge-hub-method.ts`, still **last** in
  `ANTIGRAVITY_ACCOUNT_METHODS` (upstream tests index into that array).

- **No nested fan-out (2026-12):** a worker started by an orchestrator may not start more workers.
  `assertWorkerMayNotStartWorkers` (`src/main/runtime/rpc/methods/orchestration/worker/start/admission/worker-nesting-guard.ts`,
  hooked into `worker-start-method.ts`) refuses `worker-start` when the caller is itself a worker dispatch; follow-ups to an
  existing worker, `check`, `ask` and `send` still work, so workers can read and message siblings. Opt out by starting
  Orca itself with `ORCA_ALLOW_NESTED_WORKERS=1` (read from Orca's process env, not the worker's shell). The `agent-delegation` skill says so up front.

- **Imminent-limit handoff (2026-12):** at ≥95% used, or when the coordinator's pace runs out within 20 minutes, the
  usage brief (`delegation-advice.ts`) tells it to hand the whole remaining task to the best strong worker with a full
  handoff spec, instead of only delegating briefable pieces.

### 10. Multiple accounts for Mistral Vibe

Mistral Vibe keeps one API key at a time, read from env, `~/.vibe/.env` or the macOS keychain. Orca saves a
key per account in an encrypted vault; using one is per-terminal env pinning, never switching.

- **Ground truth (verified vs mistral-vibe 3.1.4):** credential priority is env `MISTRAL_API_KEY` >
  `$VIBE_HOME/.env` (env relocates the config, default `~/.vibe`) > macOS keychain (service `ai.mistral.vibe`,
  `MISTRAL_API_KEY`; a browser sign-in provisions a subscription-scoped key). `MISTRAL_API_KEY` in the spawn env
  outranks the keyring, and the keychain item is only ever read, never written.
- **Identity:** `GET https://console.mistral.ai/api/vibe/whoami` with the Bearer key returns
  `{plan_type, plan_name, customer_id, ...}`. An account = a saved API key, deduped by the first 32 hex chars of
  sha256(key); whoami names it (customer id short form — it returns no email). Saving is refused while whoami
  cannot name the account.
- **RPC (no select method):** `accounts.mistralList` (`workspace`), `accounts.mistralAddCurrent`,
  `accounts.mistralRemove` (`accounts-admin`). Raw keys never cross RPC; the service exposes
  `readAccountApiKey` for main-process launch env injection only.
- **Files:** `src/shared/mistral-account-types.ts`, `src/shared/rpc-contract/mistral-account-params.ts`,
  `src/main/mistral/mistral-account-store.ts`, `mistral-credential-source.ts`, `mistral-whoami.ts`,
  `mistral-account-service.ts`, `mistral-account-host.ts` (+ `mistral-account-service.test.ts`),
  `src/main/runtime/rpc/methods/accounts/mistral-accounts.ts`, plus the renderer pin files
  `src/renderer/src/runtime/runtime-mistral-accounts-client.ts`,
  `src/renderer/src/lib/mistral-launch-accounts.ts`, `MistralAccountsSection.tsx` (+ the
  `accounts-pane-mistral-section.tsx` / `accounts-mistral-search.ts` wrappers) and
  `src/main/mistral/mistral-terminal-account-pin.ts`.
- **Hooks into:** `rpc-method-registry.ts` (import + one `...MISTRAL_ACCOUNT_METHODS` spread, exactly two lines),
  `account-runtime-capabilities.ts` (`MISTRAL_ACCOUNTS_RUNTIME_CAPABILITY = 'accounts.mistral-vibe.v1'`),
  and regenerated `rpc-params-catalog.generated.ts` (don't hand-merge).
- **Merge gotchas:** `rpc-method-registry.ts` runs at the oxlint max-lines gate (279/300 non-blank non-comment
  after this hook); if upstream grows it, the mistral spread must move into a combined fork method group to keep
  the two lines. `mistral-vibe`'s own key locations (`$VIBE_HOME/.env`, keychain `ai.mistral.vibe`) are external
  facts, not Orca files — re-verify on the next mistral-vibe release before touching `mistral-credential-source.ts`.
- **Session usage (ledger `mistral` provider):** `src/main/mistral/vibe-session-usage.ts` reads
  `$VIBE_HOME/logs/session/unified/<id>/` in the usage scan worker (result key `mistral` on
  `collectAccountSources`, threaded through `usage-scan-worker-{protocol,client,spawn,entry}.ts`). Cumulative
  `projection_delta` counters are real, so nothing is estimated: input excludes the cached share, `totalTokens`
  = non-cached input + output + cached (mistral-vibe's own total leaves cached out), the day is the max record's
  session `updatedAt`, `activity` counts metered records. Rollups carry `owner.json`'s `organizationId+userId`
  so `account-usage-source-owners.ts` credits the saved account with that organization (`SingleLoginAccounts.organizationId`),
  else the account whose key was active. Mirrors kiro: no scanner-side vanished-session retention — the ledger's
  growth deltas keep history; mtime-keyed session cache like `kiro-cli-session-usage.ts`.
- **Quota probe:** `src/main/rate-limits/mistral-account-usage-probe.ts` reads `GET api.mistral.ai/v1/billing/budget`
  with a saved key (`vibe_budget.usage_percentage/reset_at` becomes the `monthly` window; `reset_at` only names the
  reset, so the window length is the remaining time). 403 = the account lacks `see_org_inference_usage` → status
  `unavailable`; `GET /v1/billing/subscription` (`plan_name`) is best-effort and never blocks the reading. Mistral
  API keys never rotate, so the probe's `update` login hook is a documented no-op.
- **Rate-limit wiring:** `saved-account-usage-wiring.ts` mistral block (`setMistralAccountsReader` + probe), the
  fork-owned partial `rate-limits/service/service-mistral-accounts.ts` (tracker, cache
  `userData/mistral-accounts/usage-cache.json`, setters, active-account probe) hooked with one
  `service-fetch-control.ts` composition line, and one `service-full-cycle-preparation.ts` poll trigger — with no
  live provider there is no `state.mistral`, readings publish as `mistralAccounts` (optional field beside
  `kiroAccounts` in `rate-limit-types.ts`). `provider: 'mistral'` joins `ProviderRateLimits` (display name in
  `usage-provider-windows.ts`; filtered from the polling plan in `service-polling.ts`; status-bar letter `V`).
- **Saved-account roster/stats hooks:** the status bar's saved-accounts path carries `mistralAccounts`
  (`use-status-bar-controller.ts` → `usage-roster-saved-accounts.tsx`, the same single-login row shape and
  `SavedAccountUsageRows.tsx` rows as Kiro), and the Stats page's plan-limits list gains a
  `savedAccountRows('mistral', ...)` entry in `usage-account-limits-model.ts` — with no live provider meter
  there is no fallback row, only the saved accounts' readings (FORK.md §7). Mistral Vibe also joins cross-agent
  delegation (`--agent mistral-vibe --account`, tier standard, monthly reset) — see section 8.
- **Per-terminal pinning (pin-mode, like Claude/Codex — not switch-mode like Kiro):** the picker and hand-off
  offer saved accounts through `useMistralLaunchAccounts` (`mistral-launch-accounts.ts`, kiro's >=2-accounts
  rule, System default first), wired on the pin side in `agent-row-launch-accounts.tsx` (terminal rows only)
  and `ContinuationAccountSelect.tsx` (terminal hand-offs; `prepare` has nothing to switch, the pick rides
  `launchInput.launchAccountId` like Claude/Codex). The launch encodes `ORCA_PIN_MISTRAL_ACCOUNT` with the
  shared `agent-terminal-account-pin.ts` helpers (one fork branch in `agent-terminal-account-pins.ts`), and
  main consumes it at the codex pin's site in `ipc/pty/host-env/spawn-host-env.ts`:
  `applyMistralTerminalAccountPin` injects `MISTRAL_API_KEY=<saved key>` and strips the hint; WSL drops it,
  an unresolvable id refuses like Claude's pin. Accounts pane + search hooks: `AccountsPane.tsx` (+1 import,
  +1 render after Kiro) and `settings-navigation-capability-sections.ts` (+1 search-entries merge).

- **2026-12:** Vibe 3.x runs as `vibe-rs` (its Python launcher execs it); `agent-process-recognition.ts` maps that name
  to `mistral-vibe`, so pane detection, readiness and the Background Tasks fallback see it. In the `agent-delegation`
  skill, Vibe coordinators wait with `--timeout-ms 280000` (Vibe kills foreground commands at 300 s).
- **Status hooks (2026-12, Vibe 2.21+; payloads captured from 3.1.5):** `mistral-vibe` is a managed hook agent like
  Kiro. `vibeHookService` (`src/main/mistral/vibe-hook-service.ts`) writes `~/.orca/agent-hooks/mistral-vibe-hook.sh`
  (`.cmd` on Windows, run by bare path since Vibe uses Git Bash or PowerShell) and six `[[hooks]]` tables named
  `orca-status-*` inside `# >>> orca-managed-vibe-hooks` markers of `$VIBE_HOME/hooks.toml`
  (`vibe-hooks-toml.ts`, built on the shared `managed-toml-ownership.ts`; tables running Orca's script are reclaimed
  wherever edits moved them; `vibe-hooks-toml.test.ts` guards user bytes). The script is silent (non-JSON stdout is a
  hook failure in Vibe) and posts to `/hook/mistral-vibe` with curl's 1.5 s cap, since `pre_tool` gates the tool.
  Events (`providers/mistral-vibe/mistral-vibe-events.ts`): `pre_agent` (`match = "main"`) opens the turn → working;
  `pre_tool`/`post_tool` → working with tool fields (`post_tool` clears an answered approval); `post_agent`
  (`match = "main"`, the turn end) → done with `response_text`; `notification` filtered to `approval_requested` /
  `question_asked` → waiting, `turn_failed` → done with `outcome: failure` (post_agent never fires for a failed
  turn); `session_end` → done. `session_start` is not used: Vibe fires it lazily at the first prompt. The main agent
  reports `agent_name: "default"`, yet `match = "main"` selects it. Provider session = `session_id` (its
  `transcript_path` is a directory).
- **Readiness (`agent-state-rules/mistral-vibe.json`):** hooks `turn-end` (post_agent/turn_failed settle a turn) plus
  a live-screen rule from captured 120×36 and 80×24 screens: the empty `>` row under the `── <model> · <policy> ─`
  rule, with no spinner row (`Initializing…`, `… to interrupt)`) directly above, is rest; anything else (startup,
  busy turn, draft, trust or permission dialog) holds. Input typed during the ~9 s `Initializing…` is queued by Vibe.
- **Usage-limit retries:** `mistral-vibe-turn-failure.ts` types the `turn_failed` message (`rate_limit` for Vibe's
  "Rate limits exceeded…", no-credit and quota wordings, never the run's own `--max-price` budget;
  `authentication_failed` for "Invalid API key"), and `vibe-turn-failure-fact.ts` turns `rate_limit` into
  `usageLimitReached` for `terminalRequestError` (one fork branch), so the coordinator retries on another saved Vibe
  account. SSH hosts get the same tables in the remote `~/.vibe/hooks.toml` (remote `VIBE_HOME` is not read).
- **Hooks into upstream:** `mistral-vibe` appended to `AGENT_HOOK_TARGETS`, `AGENT_HOOK_SOURCES`,
  `HOOK_SOURCE_BY_PATHNAME`; one case each in `provider-dispatch.ts`, `provider-event-routing.ts` (new turn, turn
  end, tool fields) and `agent-session-resume.ts`; one entry per map in `managed-agent-hook-registry.ts` and
  `remote-managed-hook-installers.ts`; `mistralVibe` in `RAW_BUNDLED_AGENT_STATE_RULE_FILES`; the Vibe branch in
  `terminal-request-error.ts`. All marked `// Fork (FORK.md §10)`.

### 11. OpenCode delegation and account pins (upstream's managed data accounts)

Upstream already gives OpenCode multiple accounts: `ManagedDataAccountService` (providers 'opencode'/'devin',
`userData/managed-data-accounts`) stores each account's data home and exposes
`environmentForAccount('opencode', id)` → `{XDG_DATA_HOME, XDG_STATE_HOME, OPENCODE_DB: 'opencode.db',
OPENCODE_AUTH_CONTENT: ''}`, applied to launches by `applyManagedDataAccountEnvironment`
(`managed-data-accounts/launch-environment.ts`), which honors the per-launch store request
`ORCA_DATA_ACCOUNT_ID` (id or `system`). This fork adds per-terminal account choice and delegation rows
on top, without touching upstream's account plumbing.

- **Per-account usage rows:** every row — the active account included — is read with that account's own
  key: the probe (`src/main/rate-limits/opencode-account-usage-probe.ts`, fork-owned) builds the account's
  env (`environmentForAccount`) and reuses upstream's `fetchOpenCodeGoUsage` keyed path, so a row never
  borrows the active account's reading (upstream's live `opencode-go` meter keeps its own resolution).
  The tracker/cache mirrors Mistral's (`SavedAccountUsageTracker('opencode-go', …,
  `userData/opencode-go-accounts/usage-cache.json`), fork partial `RateLimitServiceOpenCodeAccounts`appended to`service-mistral-accounts.ts`, one poll-trigger line in `service-full-cycle-preparation.ts`,
  reader + probe wired in `saved-account-usage-wiring.ts`), publishing as `openCodeAccounts`beside`mistralAccounts`in`rate-limit-types.ts`. Roster/stats: `use-status-bar-controller.ts`(+1 line) →`usage-roster-saved-accounts.tsx` (`opencode-go`branch, rows under the live meter row) and`usage-account-limits-model.ts` (`opencode-go`moves from single-account providers to`savedAccountRows(...)` with the live meter as fallback). Key resolution reuses upstream's sync
  SQLite/DB reads; fingerprints for the system-row match are cached 10 minutes (kiro-whoami precedent).
- **Per-terminal pin:** the picker and hand-off offer the managed accounts through
  `useOpenCodeLaunchAccounts` (`use-openencode-launch-accounts.ts`, kiro's >=2-accounts rule, System
  default first, `accounts.listData` RPC), wired pin-side in `agent-row-launch-accounts.tsx` and
  `ContinuationAccountSelect.tsx` (both opencode and opencode2). The launch encodes
  `ORCA_PIN_OPENCODE_ACCOUNT` (`agent-terminal-account-pin.ts` union + `agent-terminal-account-pins.ts`
  branch); main consumes it at the mistral pin's site in `spawn-host-env.ts`:
  `applyOpenCodeTerminalAccountPin` (`src/main/opencode/opencode-terminal-account-pin.ts`) validates the
  id and sets `ORCA_DATA_ACCOUNT_ID` (upstream applies the overlay), `system-default` becomes the
  `system` store request, WSL drops it, an unresolvable id refuses like Claude's pin. `spawn-host-env.ts`
  sits near the 300-line gate after this hook: if upstream grows it, move the pin consumption calls
  into one shared fork helper.
- **Delegation:** opencode joins `DELEGATION_AGENTS` (append-only, last), `worker-start --agent opencode
  --account` (see §8), and the usage tables: `--account <label>` matches the saved display name;
  the `system` row appears only when the machine store's Go key matches no saved account's key
  (both resolved through upstream's key tiers over each account's env). Preferences: `agentOrder`
  default ends with `opencode`, profile tier `standard` merges in on read like mistral-vibe's.

### 12. Usage windows ledger (1h / 5h / weekly / all-time)

Extends the local per-account usage ledger (`orca-account-usage-ledger.json`, kept at schema `version: 2`)
with UTC-hour buckets (`'YYYY-MM-DDTHH'`) and per-model breakdowns so Stats & Usage tracks token usage per
CLI, account, and model across `1h`, `5h`, `7d`, `30d`, `90d`, and `all` windows — stored until manually removed.

- **Hourly bucketing:**
  - Timestamped scanners (`vibe-session-usage.ts`, `kiro-cli-session-usage.ts`, `antigravity-session-usage.ts`)
    emit exact `hourlyBuckets` through `SourceRollupBuilder` (`usage-source-rollups.ts`). Mistral Vibe walks
    journal segments chronologically with monotonic high-water marks so multi-hour sessions split into exact
    per-hour deltas whose sum equals the session total.
  - Day-only scanners (Claude, Codex, OpenCode) stamp non-baseline positive daily deltas into the current UTC
    hour (`recordHourlyForSource` in `account-usage-hourly-model.ts`); baseline collections skip hourly stamping
    so pre-existing logs do not spike `1h`.
  - Window cutoffs: `1h` = current UTC hour (1 bucket), `5h` = last 5 UTC hours (`now - 4h..now`); `7d`/`30d`/
    `90d`/`all` aggregate from daily `account.buckets` so pre-existing v2 daily history is preserved 100%.
  - Fixed OpenCode cache double-counting in `account-usage-buckets.ts` (`cachedInputTokens` already includes
    `cacheWriteInputTokens`).
- **Manual removal without re-crediting:** `removeAccountUsageEntry` deletes either a single model's buckets
  or an entire account's stored buckets/hourly history while leaving `providers[provider].sources` (`seen` and
  `seenHourly`) intact, so existing logs on disk never re-credit removed history on subsequent refreshes, while
  genuinely new usage above those high-water marks is credited normally.
- **Files:** `src/shared/account-usage-windows-types.ts`, `src/main/usage/account-usage-hourly-model.ts`,
  `src/main/usage/account-usage-windows-summary.ts`, `src/main/usage/account-usage-windows.test.ts`,
  `src/renderer/src/components/stats/use-account-usage-windows.ts`,
  `src/renderer/src/components/stats/UsageHourlyChart.tsx`,
  `src/renderer/src/components/stats/UsageWindowsAccountRow.tsx`,
  `src/renderer/src/components/stats/UsageWindowsSection.tsx`.
- **Hooks into:** `account-usage-ledger-types.ts` (`hourlyBuckets?`), `usage-source-rollups.ts` (optional `hour`
  arg on `SourceRollupBuilder.add`), `account-usage-ledger-model.ts` (`seenHourly?`, `hourly?`,
  `recordHourlyForSource`), `account-usage-ledger.ts` (`getWindowsSnapshot`, `removeEntry`),
  `account-usage-desktop.ts` (`accountUsage:getWindowsSnapshot`, `accountUsage:refreshWindows`,
  `accountUsage:removeEntry`), `agent-usage-api.ts` + `account-usage-bridge.ts`, `UsageOverviewPane.tsx`
  (+1 import, +1 render above `UsageAccountsSection`), `en.json` (`stats.usageWindows.*`).

### 13. Session-scoped Background-task sidebar panel with live shell progress & ETA estimates

Adds a **Background Tasks** right-sidebar panel (`'background-tasks'`) scoped by default to **This session** (`session` | `workspace` | `all`), showing the actual background tasks running inside the focused agent session rather than duplicating the left sidebar's global list of top-level sessions:

1. **Background shells (`kind: 'shell'`)** — e.g. Claude Code's `"1 shell still running"` builds/scripts, structured-session background commands, and OS descendant processes under the session's agent PID, with live `.output` log tails, parsed build step counters (`[2410/4900]` / `%`), CPU %, and PID.
2. **Background subagents (`kind: 'subagent'`)** — in-session child agents/subagents.
3. **Delegated orchestration workers (`kind: 'worker'`)** — child workers linked via `dispatch_contexts.creator_pane_key` (with stop controls and click-to-focus).

- **Session shell + durable worker + duration-prior RPC (`delegation.backgroundTasks`):**
  - Appended in `DELEGATION_METHODS` (`src/main/runtime/rpc/methods/delegation/delegation-methods.ts`) with params `DelegationBackgroundTasksParams` (`recentMinutes`, `paneKey`, `worktreeId`) in `src/shared/rpc-contract/delegation-params.ts`.
  - `src/main/delegation/session-background-shells.ts` + `src/main/delegation/claude-background-shell-logs.ts` read live pane shell contexts from `agentHookServer.readPaneBackgroundShellContexts()`, tail the last 16 KB of Claude's `/tmp/claude-<uid>/<project>/<sessionId>/tasks/*.output` files to extract clean log tails and step/percent progress (`[done/total]` or `%`), and attach live OS descendant PID/CPU/elapsed stats via `@orca/process-host`.
  - `src/main/delegation/background-tasks-query.ts` reads active and recent dispatches (including `creator_pane_key`) plus empirical `medianMs` / `p75Ms` duration priors from the orchestration DB.
- **ETA estimation heuristics (`background-task-eta.ts` + `background-task-eta.test.ts`):**
  - Every estimate is explicitly labeled (`~Xm left (est.)`, `+Xm past ~Ym (est.)`, `Waiting on input`, `Stalled? (est.)`) and never renders `0s left` or negative values.
  - **Sleep timers count down exactly:** a pure wait timer agents set between checks (`sleep 480`, optionally
    `; echo wake`, units s/m/h/d) shows "Xm Ys left" (no "est.", basis `timer`) and "Timer ending…" past its length,
    instead of "Longer than usual · no estimate". Anything after the sleep other than an echo keeps the normal priors.
  - Precedence: terminal `done`/`failed` → `waiting`/`blocked` → **live shell step/percent velocity pacing (`basis: 'steps'`, e.g. Ninja `[2450/4900]` → exact linear remaining ETA)** → stale heartbeat (`>120s` without background wait) → command-class duration priors (`basis: 'command'`: 20m heavy native/Gradle/Ninja builds, 8m media renders, 4m standard builds, 3m test suites, 90s general shell) → subagent completion-ratio pacing → per-pane `stateHistory` median → DB `agentPrior` / `globalPrior` → conservative per-agent defaults.
- **Click to follow the log:** a shell card opens a terminal tab running `tail -n 200 -F <task>.output`
  (`Get-Content -Wait` on Windows; `background-task-log-terminal.ts`). The tab first prints the task's command,
  PID and folder, and "No output yet" while the log is empty: a quiet command such as `sleep` writes nothing until it
  ends, which made the tab look like the wrong terminal.
- **Files:** `src/shared/delegation/background-tasks-types.ts`, `src/main/delegation/background-tasks-query.ts`,
  `src/main/delegation/session-background-shells.ts`, `src/main/delegation/claude-background-shell-logs.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/background-task-eta.ts` (+ `background-task-eta-priors.ts`, `background-task-eta.test.ts`),
  `src/renderer/src/components/right-sidebar/background-tasks/background-task-item.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/background-task-scope.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/background-task-shell-items.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/background-task-merge.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/use-active-background-task-count.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/use-background-tasks-feed.ts`,
  `src/renderer/src/components/right-sidebar/background-tasks/BackgroundTaskCard.tsx`,
  `src/renderer/src/components/right-sidebar/background-tasks/BackgroundTasksPanel.tsx`.
- **Hooks into:** `server-status-queries.ts` (`readPaneBackgroundShellContexts`), `STATIC_RIGHT_SIDEBAR_TABS` (`ui-chrome-types.ts`), `normalizeRightSidebarTab`
  (`ui-selection-normalization.ts`), `normalizeRightSidebarRoute` (`right-sidebar-route.ts`),
  `getDefaultRightSidebarActivityItems` (`right-sidebar-default-activity-items.ts` +
  `activity-bar-arrangement.test.ts`), `useRightSidebarActivityItems` (`use-right-sidebar-activity-items.ts`),
  `RightSidebarPanelContent` (`right-sidebar-panel-content.tsx`), `delegation-params.ts`,
  `delegation-methods.ts`, regenerated `rpc-params-catalog.generated.ts`, and `en.json`
  (`rightSidebar.backgroundTasks.*`).

- **2026-12 fixes (session panel accuracy):**
  - **Hook-less agents (Vibe, Kiro, OpenCode):** when the focused pane has no hook shell context (or only a pid-less canonical row), `readPtyFallbackContext` in `session-background-shells.ts` reads the pane's PTY root via `getPtyIdForPaneKey` + `listProcesses({ targetOwnerOnly })` and lists its descendant jobs, so "Waiting for 1 background task" in Vibe now shows up.
  - **Killed shells:** Claude ends a stopped shell's `.output` with `[killed]`; it now settles as failed with `Stopped` (exit 137) instead of staying "Running" forever.
  - **Folder + stable order:** each shell record carries `cwd` (leading `cd <dir>` or the pane cwd) shown as "in …/repo"; rows sort by state, then start time (not `updatedAt`, which reshuffled every poll).
  - **Live output on click:** shells with a log (`outputPath`) open a plain terminal tab running `tail -n 200 -F` (`Get-Content -Wait` on Windows) via `background-task-log-terminal.ts`; others reveal the owning pane. No extra panel UI.
  - **ETA:** main keeps 10-minute step samples per shell (`attachStepVelocity`) and the renderer paces from that live rate (cap 24h for Chromium-scale builds). Overruns show "Longer than usual · no estimate" instead of a growing "+Xh past" figure.

### 14. External Browser Use, Dusk, and Computer Use MCP (all 6 CLIs)

Disables Orca's internal browser for agent/CLI flows so agents use external browser and desktop MCP servers (`dusk`, `browser-use`, and `background-computer-use`) across all six CLIs instead of spawning Orca browser tabs.

- **Internal-browser agent policy (`src/main/browser/fork-external-browser-policy.ts` + `.test.ts`):**
  - Electron-free helper `shouldBlockAgentInternalBrowser(caller?)` and `assertInternalBrowserAllowedForAgent(caller?)`.
  - Blocks agent/CLI internal browser tab opens (`browser.tabCreate`, `browser.openUrl`) and prevents PTY host-env assembly from setting `BROWSER` to Orca's internal browser launcher, throwing a `BrowserError` pointing to `dusk`, `browser-use`, and `background-computer-use`.
  - Leaves manual desktop "+ Browser" (renderer store), mobile screencast (`caller.clientKind === 'mobile'`), offscreen page links (`caller.opensPageLink === true`), and upstream Vitest suites (`VITEST` set unless `ORCA_BLOCK_INTERNAL_BROWSER=1`) unaffected.
  - **Escape hatch:** set `ORCA_ALLOW_INTERNAL_BROWSER=1` (or `ORCA_BLOCK_INTERNAL_BROWSER=0`) to re-enable Orca's internal browser for agent flows.
- **Cross-CLI MCP installer (`fork/scripts/install-browser-use-mcp.mjs` + `config/scripts/fork.sh mcp`):**
  - Pure Node ESM, zero external deps, idempotent, preserves existing servers, comments, and symlinks (`~/.gemini/antigravity/mcp_config.json`), and never prints auth headers or tokens.
  - Discovers `$HOME/.local/bin/browser-use` (or `PATH`, falling back to `uvx --from browser-use[cli] browser-use --cli-mcp`), `$HOME/.local/bin/computer-use-mcp` (`serve`), and any existing local `dusk` entry from Claude/Kiro/Gemini/Antigravity configs (or `http://127.0.0.1:8797/mcp` if `/Applications/Dusk.app` exists).
  - Configures all 6 CLIs: Claude Code (`~/.claude.json` + Orca managed profiles `$orcaData/claude-profiles/*/home/.claude.json`), Codex (`~/.codex/config.toml`), Kiro (`~/.kiro/settings/mcp.json`), Antigravity (`~/.gemini/antigravity/mcp_config.json` and `~/.gemini/settings.json`), Mistral Vibe (`~/.vibe/config.toml` `[[mcp_servers]]` + `[mcp_servers.auth]`), and OpenCode (`~/.config/opencode/opencode.json`).
  - `config/scripts/fork.sh mcp` upgrades `browser-use[cli]` via `uv` unless `ORCA_SKIP_BROWSER_USE_UPGRADE=1` (warning-only on offline failure) and runs the installer; also invoked automatically by `config/scripts/fork.sh install`.
  - Fixed `ensure_vibe_skill_paths()` in `config/scripts/fork.sh` to define `config` and `dir` and `mkdir -p "$HOME/.vibe"` before invoking `node`.
- **Skill (`fork/skills/external-browser-mcp/SKILL.md`):** installed to all 6 CLIs by `config/scripts/fork.sh skills`, instructing agents when to pick `dusk`, `browser-use`, or `background-computer-use` and not to open Orca internal browser tabs.
- **Hooks into:** `src/main/runtime/browser/tabs/browser-tab-creation.ts` (`assertInternalBrowserAllowedForAgent` in `browserTabCreate` and `browserOpenUrlOnClient`), `src/main/ipc/pty/host-env/assembly.ts` (`!shouldBlockAgentInternalBrowser()` guard on `baseEnv.BROWSER`).

### 15. Mobile full control and Android wireless build

Extends both the desktop-bundled mobile web UI and the standalone Android app with full orchestration control, background task monitoring with ETA estimates, token usage windows (`1h`/`5h`/`7d`/`all`), multi-CLI quota bars, and Kiro/Antigravity/Mistral Vibe account management, plus local release APK build/install commands.

- **Usage windows runtime RPC (`delegation.usageWindows`):**
  - Electron-free bridge `src/main/usage/account-usage-windows-bridge.ts` registers a module-level reader callback wired in `src/main/usage/account-usage-desktop.ts`, so `src/main/runtime/**` stays Electron-free.
  - Added `DelegationUsageWindowsParams` in `src/shared/rpc-contract/delegation-params.ts` and appended `delegation.usageWindows` at the end of `DELEGATION_METHODS` in `src/main/runtime/rpc/methods/delegation/delegation-methods.ts`.
- **Mobile RPC allowlists (`src/main/runtime/rpc/server/runtime-rpc-mobile-fork-methods.ts`):**
  - Execution-host allowlist (`EXECUTION_HOST_METHODS` in `runtime-rpc-mobile-method-routing.ts`): `orchestration.workerDockStop`, `orchestration.workerDockAcknowledge`, `orchestration.workerDockResult`, `orchestration.workerStop`, `orchestration.workerList`, `orchestration.runList`, `orchestration.runShow`, `orchestration.taskList`, `orchestration.taskCreate`, `orchestration.taskUpdate`, `orchestration.send`.
  - Paired-desktop allowlist (`PAIRED_DESKTOP_METHODS` in `runtime-rpc-mobile-paired-desktop-methods.ts`): `delegation.usage`, `delegation.route`, `delegation.preferences`, `delegation.backgroundTasks`, `delegation.usageWindows`, `accounts.kiroList`, `accounts.kiroSelect`, `accounts.antigravityList`, `accounts.antigravitySelect`, `accounts.mistralList`, `accounts.listData`.
- **Mobile UI (fork-owned components + minimal `// Fork:` hooks):**
  - **Worker Dock Stop & Clear:** `mobile/src/session/native-chat/input/tasks/use-mobile-worker-dock-actions.ts` and `MobileWorkerDockRowActions.tsx` hooked into `MobileNativeChatOverlay.tsx`, `use-mobile-native-chat-composer-tray.ts`, and `MobileNativeChatWorkerDock.tsx` for per-worker Stop (`orchestration.workerDockStop`), Clear (`orchestration.workerDockAcknowledge`), and Clear all.
  - **Background tasks & ETA card:** `mobile/src/home/tabs/mobile-fork-background-tasks-rpc.ts` and `MobileForkBackgroundTasksSection.tsx` hooked into `MobileHomeAgentsTab.tsx` to poll `delegation.backgroundTasks` across connected hosts, render elapsed time + labeled estimated ETA (`est.`) across all 6 CLIs, and expose Stop (`orchestration.workerStop`).
  - **Token windows & multi-CLI quotas:** `mobile/src/home/tabs/mobile-fork-usage-rpc.ts` and `MobileForkUsageWindowsSection.tsx` hooked into `MobileHomeUsageTab.tsx` to display `1h`/`5h`/`7d`/`all` token windows (`In · Out · Cache`, expandable per-model breakdown) and saved-account quota bars for Kiro, Antigravity, Mistral Vibe, and OpenCode.
  - **Multi-provider accounts:** `mobile/src/accounts/mobile-fork-accounts-rpc.ts` and `MobileForkProviderAccountsSection.tsx` hooked into `MobileAccountsScreen.tsx` to list Kiro, Antigravity, and Mistral Vibe saved accounts and switch Kiro/Antigravity logins from mobile.
- **Standalone Android APK workflow (`config/scripts/fork.sh`):**
  - `config/scripts/fork.sh mobile-build`: configures `ANDROID_HOME` and Java 17, runs `expo prebuild --platform android --no-install`, and builds `mobile/android/app/build/outputs/apk/release/app-release.apk` via `./gradlew assembleRelease`.
  - `config/scripts/fork.sh mobile-install [--serial <id>] [--remove-old]`: installs the built release APK via ADB (`--remove-old` explicitly uninstalls `com.stably.orca.mobile` first; never uninstalls without the flag).

### 16. Unified Ecosystem Connectors (Rikugan, OpenClaw Channels & Multimodal, Hermes Intelligence Suite)

Makes Orca the single orchestrator, UI, and local endpoint (`127.0.0.1:6770`) across Mac, Android (`dev.orca.app`), Telegram, and WhatsApp while keeping Rikugan on the Mac internal SSD as the single personal knowledge and continuity brain — engineered to keep running off the Mac internal SSD (`~/.config/orca-ecosystem/`) even when the external Thunder SSD is unplugged.

- **Rikugan Connector (`src/main/ecosystem/rikugan-connector.ts`, `rikugan-context-format.ts`, `fork/skills/rikugan/SKILL.md`):**
  - Native TypeScript port of `Rikugan/integrations/hermes/plugin/rikugan/__init__.py` talking to `http://127.0.0.1:5680/v1/tools/*` and `/mcp`.
  - Auto-provisions or reuses a scoped `Orca Ecosystem` standard-tier token (`RIKUGAN_TOKEN` in `~/.config/orca-ecosystem/.env`, mode `0600`, denying `brain.records.delete` and `brain.records.any`).
  - **Strictly opt-in / explicit on-demand (`rikuganAutoContext: false`, `rikuganAutoRecord: false`):** normal and urgent tasks in Orca or any CLI (Claude Code, Codex/ChatGPT, Kiro, Antigravity, Mistral Vibe, OpenCode) **never** auto-query or auto-record to Rikugan (`orca-auto-delegation.sh` and `observeEcosystemTurnEnded` skip Rikugan completely by default). Rikugan is consulted or updated **only** when the user explicitly requests it (e.g. mentions `Rikugan`, `/rikugan`, `--rikugan`, or explicitly invokes `mcp__rikugan__*` tools). When explicitly invoked, `prefetchRikuganContext` deduplicates `seen` node IDs per session and `scrubSecretsForRikugan` redacts tokens/OTPs.
- **OpenClaw Channel, Multimodal & Webhook Bridge (`src/main/ecosystem/openclaw-connector.ts`, `openclaw-bridge-daemon.ts` + `fork/ecosystem/orca-openclaw-bridge.mjs`):**
  - Staged into `~/.config/orca-ecosystem/runtime/` (`com.thunder.orca-ecosystem-bridge` LaunchAgent on macOS; detached hidden Node process via `@orca/process-host` on Windows; `127.0.0.1:6770`).
  - **Telegram:** long-polling Bot API, 6-digit single-use DM pairing (`orca ecosystem pair --code <n>`), live typing + throttled draft message edits, voice-note STT transcription, and `/status`, `/review`, `/rikugan` commands.
  - **WhatsApp:** Baileys multi-device Web socket (`~/.config/orca-ecosystem/whatsapp-auth/`), QR pairing (`orca ecosystem whatsapp --login` + Desktop QR view), Note-to-Self ("Message Yourself") + owner allowlist, hard broadcast/story block (`status@broadcast`, `@newsletter`), outbound message-ID loop guard, `👀`/`✅` reactions, and voice PTT transcription.
  - **Unified Endpoint & Webhooks:** `POST /v1/ask`, `POST /webhooks/:hookName`, and `POST /v1/notify` (proactive outbound push), typed via `ECOSYSTEM_CHANNEL_IDS` in `src/shared/ecosystem/ecosystem-types.ts`.
- **Hermes Intelligence Suite (`src/main/ecosystem/hermes-learning-connector.ts`, `hermes-skills-hub.ts`, `fork/ecosystem/orca-hermes-mcp.mjs`, `fork/skills/hermes-suite/SKILL.md`):**
  - Registers `orca-hermes` MCP across all 6 CLIs providing `orca_ptc` (Programmatic Tool Calling over a local Python/Unix-socket RPC kernel with 40%/60% `50 KB` stdout cap + spill file recovery), `orca_review` (independent senior reviewer subagent), `orca_skills_hub`, `orca_session_recall`, and `ecosystem_notify`.
  - Enforces Trojan-Source/bidi unicode stripping, Hermes's `<=60`-char skill routing description rule, `skill-scanner` validation, and automatic snapshots in `~/.config/orca-ecosystem/skill-backups/` for 1-tap `undo-skill`.
  - Replaces legacy standalone `ai.hermes.gateway` / `~/.hermes` completely so Orca is the sole unified runtime.
- **CLI, RPC & UI surfaces:**
  - `src/cli/specs/ecosystem.ts`, `src/cli/ecosystem/ecosystem-handlers.ts`, `src/cli/ecosystem/ecosystem-handler-group.ts` (`orca ecosystem {up|down|status|sync|ask|review|learn|undo-skill|skills|pair|telegram|whatsapp|notify}`).
  - Shared conversation history (`src/main/ecosystem/ecosystem-chat-store.ts` → `~/.config/orca-ecosystem/chat-history.json`, mode `0600`) unifies messages across Desktop, Mobile, WhatsApp, Telegram, and Hermes `/review` & `learn`.
  - Appends `delegation.ecosystemStatus`, `delegation.ecosystemControl`, `delegation.ecosystemAsk`, and `delegation.ecosystemLearn` at the end of `DELEGATION_METHODS` and `MOBILE_FORK_PAIRED_DESKTOP_METHODS`.
  - **Desktop UI:** prominent top-left sidebar button `EcosystemSidebarEntry.tsx` (in `SidebarNav.tsx`) opening full-workspace `EcosystemWorkspacePage.tsx` (`EcosystemChatPane.tsx` + `EcosystemSetupAndHermesPane.tsx`, mounted in `AppWorkspaceShell.tsx`), plus right-sidebar `EcosystemHubPanel.tsx`.
  - **Mobile UI (`dev.orca.app`):** `MobileForkEcosystemSection.tsx` + `MobileForkEcosystemSetupViews.tsx` + `MobileForkEcosystemHermesView.tsx` (`[Chat | Setup & Skills]` tabs with WhatsApp QR `<Image>`, Telegram Connected badge + BotFather setup, 6-digit pairing approvals, Skills Hub search/install, and opt-in Rikugan toggle) rendered at the top of `MobileHomeFeedTab.tsx`, `MobileHomeBotsTab.tsx`, and `MobileHomeAgentsTab.tsx`.
  - **Upstream Auto-Updater Disabled (`FORK_UPDATES_DISABLED`):** Official upstream update checks/downloads/prompts are disabled in `src/main/updater/updater-service.ts` and `mobile/src/home/MobileHomeAppUpdateCard.tsx` since fork builds are managed directly from `T-Gojo/orca` across macOS, Windows, and Android.

### 17. Sidebar grouped by machine

Once more than one host exists (this Mac, a paired Windows PC, SSH boxes), the left sidebar groups projects under one
collapsible section per machine, using upstream's existing host sections (`addHostSectionRows`) that upstream only shows
under an explicit host filter. With a single host nothing changes.

- **Files:** `src/shared/sidebar-list/hosts/fork-host-grouping.ts` (`FORK_GROUP_SIDEBAR_BY_HOST`, `isSidebarHostScoped`).
- **Hooks into:** `use-section-rows.ts`, `sidebar-feed-rows.ts` (`hostScoped`, `preferProjectGrouping`), and
  `rendered-sidebar-worktree-order.ts` (`needsHostSections`) so keyboard order matches the rendered sections.

### 18. Memory-pressure governor (bots pause, idle chats stop sooner)

Every 30 s the main process samples memory pressure (`kern.memorystatus_vm_pressure_level` on macOS, `MemAvailable` on
Linux, free-memory ratio on Windows). On macOS, swap growing ≥128 MB between samples or ≥92% full also counts as
elevated, since the kernel level often stays "normal" while a 16 GB Mac swaps hard. While it is elevated or critical:

- the native-chat idle-stop window shrinks to 5 min (elevated) / 2 min (critical), so idle chat agent processes exit sooner
  (even with "Never"); working chats are untouched;
- after ~1 min of pressure every unpaused bot is paused (mail held, nothing dropped). Only bots it paused are resumed, after
  ~5 min of normal memory, with their held mail released. The set survives restarts in
  `<userData>/memory-pressure-paused-bots.json`. The per-bot Pause/Resume in the bot menu still works manually.

- **Files:** `src/main/resource-governor/memory-pressure-level.ts`, `src/main/resource-governor/memory-pressure-governor.ts`.
- **Hooks into:** `core-runtime-activation.ts` (starts it), `workspace-process-listing.ts` (`idleSweep.idleMs`).

### 17. Antigravity headless mode (default OFF since 2026-12-06, switchable)

**Default changed 2026-12-06 (owner's call):** `antigravity.delegationMode` now defaults to `"orca"`: each
Antigravity worker opens in its own visible `agy` terminal, orchestrated like any other worker, because a
headless `agy -p` run shows nothing until it ends and can't be watched or taken over. A finished worker's tab
shows upstream's "Finished · closes in m:ss" banner with **Keep open** (`orchestration.workerKeepOpen`): kept,
neither Orca nor the coordinator may close it (`worker-stop` is refused) and the user continues in it. Headless
stays available for small tasks (`orca config set antigravity.delegationMode headless`). **No account choice
(2026-12-06):** in both modes every Antigravity worker uses whatever account is signed in to `agy` (`system`, so no
overlay login folder). `resolveAntigravityHeadlessAccount` always returns `system` (a stored
`antigravityHeadlessAccount` is ignored), the Settings picker and the `orca config` key are gone, and `delegation
route`, the usage brief and `worker-start --account` never pick or accept another Antigravity account
(`delegation-service.ts`, `delegation-advice.ts`). The skill now tells
coordinators to use `worker-start`, never a hand-run `agy -p` background shell. Defaults live in
`antigravity-delegation-mode.ts`, `default-global-settings.ts` and `host-owned-settings.ts`.

Originally (per Antigravity Terms §6 and FAQ) Orca defaulted `antigravity.delegationMode` to `"headless"` so Antigravity
delegation uses only the unmodified `agy` CLI in headless print mode (`agy -p`), on one pinned account, with no
account rotation and no direct OAuth token calls from Orca. Existing vault data, probe homes, and rewritten-login
code remain intact; switching back to `"orca"` restores multi-account behavior immediately.

- **Settings (`HostOwnedSettings` + `orca config` CLI + Settings UI):**
  - `antigravity.delegationMode` (`antigravityDelegationMode`): `'orca'` (default) | `'headless'`.
  - `antigravityHeadlessAccount`: removed from the CLI and Settings on 2026-12-06; always `system` (the signed-in `agy` login).
  - `antigravity.headlessMaxParallel` (`antigravityHeadlessMaxParallel`): integer `1..16` (default `2`) concurrent `agy -p` runs on the pinned account.
  - CLI: `orca config get|set|list` (`src/cli/specs/config.ts`, `src/cli/config/config-handlers.ts`).
  - Settings UI: `AntigravityHeadlessModeRows.tsx` inside Settings → Accounts → Antigravity.
- **Headless worker execution:** `orchestration worker-start --agent antigravity` runs
  `agy -p "<spec>" --output-format json [--model ...] [--effort ...] --print-timeout <cap> --add-dir <worktree>`
  (or pipes long specs over `--input-format stream-json --output-format stream-json`) in the worker's worktree
  under a per-account concurrency semaphore (`HeadlessConcurrencyPool`). On exit, stdout/JSON is archived to
  `userData/antigravity-headless-sessions/<dispatchId>.json` and `worker_terminal_archives` (`transcript_pin` v2),
  `conversation_id` is saved in `worker_terminal_resources.resume_session`, and `worker_done` (or `escalation` on
  failure) is posted to the Run mailbox so `orchestration check --wait` and `worker-read` work unchanged.
  Follow-ups (`orchestration send --to dispatch:<id>`) resume with `--conversation <conversation_id>`.
- **Pinned routing & usage brief:** `delegation-usage.ts`, `delegation-route.ts`, and `delegation-service.ts` expose
  only the single pinned Antigravity account in headless mode, refuse non-pinned `--account` overrides, never rotate
  Antigravity accounts, and fall back to other agent tiers when the pinned account is out of quota. The injected
  usage brief announces `antigravity: headless-only (pinned: <account>), no rotation`.
- **No direct OAuth token use:** `google-userinfo-identity.ts` refuses Google userinfo requests in headless mode,
  `ForkAntigravityAccountService` skips native credential reads/reconciliation, and `antigravity-headless-usage-probe.ts`
  limits `agy -p /usage` quota probing to only the pinned account.
- **Files:** `src/shared/agent-accounts/antigravity/antigravity-delegation-mode.ts`,
  `src/main/antigravity/antigravity-headless-mode.ts`, `src/main/antigravity/antigravity-headless-command.ts`,
  `src/main/antigravity/antigravity-headless-concurrency.ts`, `src/main/antigravity/antigravity-headless-archive.ts`,
  `src/main/antigravity/antigravity-headless-settlement.ts`, `src/main/antigravity/antigravity-headless-runner.ts`,
  `src/main/rate-limits/antigravity-headless-usage-probe.ts`,
  `src/main/runtime/rpc/methods/orchestration/worker/start/antigravity-headless-worker-start.ts`,
  `src/main/runtime/rpc/methods/orchestration/worker/start/antigravity-headless-worker-lifecycle.ts`,
  `src/cli/specs/config.ts`, `src/cli/config/config-handlers.ts`,
  `src/renderer/src/components/settings/accounts/providers/AntigravityHeadlessModeRows.tsx`.
- **Hooks into:** `global-settings-base.ts`, `default-global-settings.ts`, `host-owned-settings.ts`,
  `google-userinfo-identity.ts`, `native-account-fork-service.ts`, `native-account-host.ts`,
  `provider-account-services.ts`, `saved-account-usage-wiring.ts`, `service-state.ts`, `rate-limit-service.ts`,
  `delegation-usage.ts`, `delegation-route.ts`, `delegation-service.ts`, `delegation-advice.ts`,
  `delegation-methods.ts`, `worker-start-method.ts`, `worker-follow-up-choice.ts`, `worker-observation.ts`,
  `single-worker-stop.ts`, `AntigravityAccountsSection.tsx`, `src/cli/specs/index.ts`,
  `handler-group-manifest.ts`, `fork/skills/agent-delegation/SKILL.md`.

### 19. Resources (RAM) right-sidebar panel and background-launch handover

- **Resources panel (per machine):** a right-sidebar tab (`'resources'`, memory-stick icon) with one section per
  machine: this one and every paired machine (`runtimeEnvironments`), each read from its own runtime, so a Windows PC
  shows Windows RAM and the Mac shows macOS RAM. Each section: host RAM used/total, Orca app, then every terminal and
  chat agent (plus "Other agent processes" for unattributed agents such as headless workers) largest first, with a
  Working/Idle dot (CPU ≥ 3% or terminal output in the last 15 s), a "Working only" filter, and Close:
  - terminal → `terminal.close` by handle (whole PTY tree ends; local orphans via `pty.kill`);
  - chat → `resources.releaseChat` (`releaseIdleSession(id, true)`: the agent stops as the idle sweep would, the
    conversation resumes on its next message); if a later sample still lists it, "Stop it now" → `agentSession.close`.
  - Working rows ask for confirmation first. Verified 2026-12-05 on macOS: a 600 MB terminal closed and its process
    exited; a Claude chat released and used memory fell 1.2 GB.
  - Paired machines get the full picture (`resources.machine`), unlike `diagnostics.memory`'s terminals-only reply.
  - **Click a row to open it:** a terminal row activates its workspace, tab and split pane (pty → tab via
    `resolveTerminalTabIdForPtyId`, then upstream's `navigateResourceSessionToTab`); a chat row opens through upstream's
    `openResourceChat`. A terminal with no tab (orphaned) opens its workspace. Paired-machine rows pass the
    environment's `runtime:` host id. `machine-resource-navigation.ts`.
  - **CLI logos:** each terminal/chat row shows its agent's own logo (`AgentIcon`: Claude Code, Codex, Antigravity,
    Kiro, …) instead of the terminal glyph; plain shells keep it. A terminal with no agent record (orphaned or
    hand-started) gets its agent from the processes under its shell (`terminal-agent-inference.ts`: one process sweep
    at most every 30 s, each answer kept 60 s). Claude Code's native binary is named for its version
    (`…/claude/versions/2.1.337`), so a version-named process is matched by its launch name or folder.
  - **Files:** `src/main/resource-governor/machine-resources.ts`, `terminal-agent-inference.ts`,
    `src/main/runtime/rpc/methods/host-management/machine-resource-methods.ts`,
    `src/shared/diagnostics/machine-resources-types.ts`, `src/shared/rpc-contract/machine-resources-params.ts`,
    `src/renderer/src/components/right-sidebar/resources/*` (`ResourcesSidebarPanel.tsx`,
    `MachineResourcesSection.tsx`, `use-machine-resources.ts`, `machine-resource-actions.ts`,
    `machine-resource-navigation.ts`).
  - **Hooks into:** `rpc-method-registry.ts` (appended `MACHINE_RESOURCE_METHODS`), regenerated
    `rpc-params-catalog.generated.ts`, `STATIC_RIGHT_SIDEBAR_TABS`, `right-sidebar-route.ts`,
    `ui-selection-normalization.ts`, `right-sidebar-default-activity-items.ts` (+ `activity-bar-arrangement.test.ts`),
    `right-sidebar-panel-content.tsx`, `en.json` (`rightSidebar.resources.*`).
- **Background-launch handover:** a copy started hidden by an agent (`ORCA_BACKGROUND_LAUNCH=1`) used to keep the
  single-instance lock forever and ignore the user's later launches (nothing opened; seen on the Windows PC). Each launch
  now passes `{ backgroundLaunch }` as single-instance `additionalData`; when a non-background, non-serve launch reaches
  a hidden copy, that copy drops `ORCA_BACKGROUND_LAUNCH` (and on macOS restores the Dock/regular policy) before the
  normal reveal. Background launches reaching it stay hidden. Covers `second-instance` launches (Windows/Linux,
  and command-line launches on macOS); a macOS Dock/Finder launch arrives as `activate` and is not handled.
  - **Files:** `src/main/window/activation/background-launch-handover.ts`; **hooks into** `single-instance-lock.ts`.

### 20. Shared MCP gateway (one copy per server) on Mac, Windows PC, and 24/7 Oracle Mumbai (`me-mcp.tp9.top`)

- **Why:** each agent session started its own copy of every stdio MCP server (≈25 processes, 0.8–1.5 GB per
  Claude Code session, plus 7 copies of `rea mcp` at ~235 MB each = 1.65 GB). Measured 2026-12-06/08 on the Mac:
  19 shareable servers now run once inside the local gateway (`NODE_OPTIONS=--max-old-space-size=192`), `Claude.app`
  Desktop shares the same gateway, heavy per-session servers (`rea`, `threejs-devtools`) sleep at ~5 MB via Rust
  `orca-rust-engine mcp-lazy-stdio`, and stateless cloud MCPs (`context7`, `shadcn`, `onejourney`) also run 24/7 on
  Oracle Mumbai (`https://me-mcp.tp9.top`).
- **Gateway:** `node fork/scripts/mcp-gateway.mjs install` writes `~/.config/orca-mcp-gateway/servers.json` (0600)
  from the stdio entries in `~/.claude.json` and `~/.gemini/antigravity/mcp_config.json` for the `SHARED` names that
  machine has, and runs `mcp-proxy` (PyPI, `uv tool install mcp-proxy`) on `127.0.0.1:5697`: `/servers/<name>/mcp`, one
  child per server shared by every client. It writes `~/.config/orca-mcp-gateway/service` once the service runs; the
  CLI installer switches configs only while that marker exists.
  - Mac: LaunchAgent `com.thunder.mcp-gateway` (`NODE_OPTIONS=--max-old-space-size=192`), log
    `~/Library/Logs/mcp-gateway.log`. 19 servers (`context7`, `shadcn`, `a11y`, `kiln`, `mobilebuildmcp`, `onejourney`,
    `open-pencil`, `flow-music`, `flow-direct`, `gflow-dusk`, `flowmusic-dusk`, `kaggle-blender`, `colab-gpu`,
    `jobboardagent`, `linkedin-direct`, `naukri-direct`, `pc-agent`, `blender-mcp`, `orca-hermes`).
  - Windows PC: scheduled task `OrcaMcpGateway` (S4U, not elevated, no window, at logon, restarts on failure), log
    `%USERPROFILE%\.config\orca-mcp-gateway\gateway.log`. 8+ servers (gflow, mac-agent, flow-music, flow-direct,
    kaggle-blender, colab-gpu, blender-mcp, orca-hermes, plus any shared entries present on the PC).
  - Per-session servers stay stdio: `background-computer-use`, `chrome-devtools`, `serena`, and lazy-wrapped `rea` &
    `threejs-devtools` (`orca-rust-engine mcp-lazy-stdio <key> 900 <cmd> <args...>` — answers `initialize` and
    `tools/list` from disk cache at ~5 MB RSS without spawning Node until `tools/call` arrives, and reaps after 15m idle).
- **CLI & Desktop configs:** `fork/scripts/install-browser-use-mcp.mjs` (`fork.sh mcp` on the Mac; `node
  fork\scripts\install-browser-use-mcp.mjs --gateway-only` on the PC) rewrites each gateway server to its URL in Claude
  Code (+ Orca Claude profiles), Codex, Kiro, Antigravity, Gemini, Vibe and OpenCode, syncs `Claude.app` Desktop
  (`~/Library/Application Support/Claude/claude_desktop_config.json`, retiring `playwright`/`elevenlabs-dusk` and
  bridging shared servers via `mcp-proxy --transport streamablehttp`), and wraps `rea` / `threejs-devtools` with
  `orca-rust-engine mcp-lazy-stdio`. Writers live in `fork/scripts/mcp-config-writers.mjs`.
  Orca's Codex account homes (`codex-accounts/*/home/config.toml`) are copied from `~/.codex/config.toml` by Orca itself
  each time it launches Codex with that account (verified on the Mac 2026-12-06).
- **Undo:** `ORCA_MCP_GATEWAY=0` with the installer writes the unwrapped stdio commands back (with their `env`);
  `mcp-gateway.mjs uninstall` stops the service and removes the marker. Config backups:
  `~/.config/orca-mcp-gateway/backup-*` on each machine.
- **Public subsets (`tp9.top`):**
  - **24/7 Oracle Mumbai (`https://me-mcp.tp9.top`):** `node fork/scripts/mcp-gateway.mjs oracle-tunnel` provisions
    Access app `"MCP gateway (Oracle)"` (managed OAuth, dynamic client registration, owner-only policy), tunnel
    `mcp-oracle` (`5cbe3680-60ec-4306-b68d-274d7693e19c`), and DNS `me-mcp.tp9.top` backed by hardened
    `mcp-gateway.service` (`MemoryMax=3G`) + `cloudflared-mcp-oracle.service` on `raj-a1-main` (`141.148.202.139`),
    serving `/servers/{context7,shadcn,onejourney}/mcp` 24/7 even when the Mac sleeps.
  - **Mac (`https://me-mcp-mac.tp9.top`):** `node fork/scripts/mcp-gateway.mjs tunnel` provisions Access app
    `"MCP gateway (Mac)"`, tunnel `mcp-mac`, and `me-mcp-mac.tp9.top` for Mac/SSD-backed cloud GPU & Flow servers
    (`PUBLIC`). Nothing that runs arbitrary code on the Mac/PC or mutates social accounts is public.
- **Runbook, security notes, client setup and verification log:** `fork/MCP-GATEWAY.md` (in this repo) and
  `rapidOrangeCom/tp9/MCP-GATEWAY.md`.

### 21. Windows PC (DESKTOP-26MMIGB) runbook: build, launch, gateway, verification

Everything here is run from the Mac over `ssh Prasanna@192.168.1.167` (the checkout is
`C:\Users\Prasanna\Desktop\MainCodeBase\orca`).

- **SSH is elevated admin in session 0.** `pnpm install`, `uv tool install` and uv-managed Python fail there with
  os error 448 ("untrusted mount point") on their junctions. Run those as the user through a one-off scheduled task:
  `New-ScheduledTaskPrincipal -UserId Prasanna -LogonType Interactive -RunLevel Limited`, action
  `powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File <script>.ps1`, write output to a log file,
  wait for a `DONE` line, then `Unregister-ScheduledTask`. Plain `node`, `git` and file edits work over SSH directly.
- **Build:** `git pull --ff-only origin main`, then (as the user) `pnpm install --frozen-lockfile` and `pnpm run build`.
  Packaging (`pnpm run ensure:electron-runtime` + `pnpm exec electron-builder --config
  config/electron-builder.config.cjs --dir`) fails with EBUSY while anything runs from `dist\win-unpacked`, so stop
  Orca's processes there first (no confirmation needed after development; see `AGENTS.md`). The daemon in
  `%LOCALAPPDATA%\Orca\daemon-host-profiles` keeps terminals alive across the restart; leave it running.
- **Launch:** the same user task with `Start-Process dist\win-unpacked\Orca.exe`. Never launch it from SSH or with
  `ORCA_BACKGROUND_LAUNCH=1` (a hidden copy would hold the single-instance lock; §19's handover fixes later launches).
- **One-step rebuild (quit → build → package → relaunch):** `fork/scripts/pc-orca-rebuild.ps1`. From the Mac:
  `git pull --ff-only origin main` over SSH, then register and start a one-off task `OrcaBuild` (Interactive,
  Limited) that runs the script; wait for the case-sensitive `^DONE ` line in `%USERPROFILE%\orca-build.log`
  (pnpm also prints "Done in …"), check `QUIT_DONE remaining=0`, `BUILD_EXIT 0` and `PACK_EXIT 0`, then
  `Unregister-ScheduledTask OrcaBuild`. The script closes Orca's window, force-stops anything still running from
  `dist\win-unpacked` after 30 s (the terminal daemon lives elsewhere and keeps terminals), and relaunches Orca
  automatically without needing owner confirmation. Takes about 10 minutes.
- **Mac install (quit → install → relaunch, no confirmation needed):** `config/scripts/fork.sh build`, then
  `osascript -e 'tell application "Orca" to quit'`, wait until `/Applications/Orca.app/Contents/MacOS/Orca` has
  exited, `config/scripts/fork.sh install`, and `open -g /Applications/Orca.app` (opens without taking focus).
- **Per-account login folders on Windows:** each Antigravity/Kiro account worker gets an overlay home mirroring
  `%USERPROFILE%` (`delegation-overlay-home.ts`). Files are copied there (file symlinks need Developer Mode); the
  registry hives (`NTUSER.DAT`, `ntuser.dat.LOG*`, `UsrClass.dat`) are skipped and any locked file is passed over,
  since one locked hive used to stop every account's worker from starting (fixed 2026-12-06).
- **Pairing:** Orca's runtime listens on 6768 (firewall rule "Orca runtime 6768", Private profile). The Mac's saved
  environment is `windows-pc` (`ws://192.168.1.167:6768`); the PC's is `mac` (`ws://192.168.1.132:6768`). Check with
  `orca terminal list --environment windows-pc` on the Mac.
- **TypeScript lists:** the PC's checker enforces explicit file lists in `config/tsconfig.tc.web.json` (TS6307) where
  the Mac's doesn't; new files imported by listed files must be added there.
- **Gateway on the PC:** `uv tool install mcp-proxy` (as the user, see above), then over SSH
  `node fork\scripts\mcp-gateway.mjs install` and `node fork\scripts\install-browser-use-mcp.mjs --gateway-only`.
  Verify each server with an MCP client (`initialize` + `tools/list`) run as the user; all 8 answered on 2026-12-06.
- **Resources panel check (§19):** from the Mac, `resources.machine` against `windows-pc` must report `win32` /
  `DESKTOP-26MMIGB`; a test terminal closed with `terminal.close` must vanish from the rows and free its memory
  (verified 2026-12-05: 16.96 → 16.27 GB, process gone).

### 22. Visible worker auto-close strip

Upstream (044e30f9469, 2026-11-25) shrank the worker auto-close banner to one muted line ("Closes 2 min after
finishing") that is easy to miss, so a worker looked like it closed silently. The fork brings back the strip:

- `worker-auto-close-banner.tsx` (`// Fork:`): accent strip with a Timer icon while the worker runs
  ("Orchestration worker running · closes 2 min after it finishes"), warning strip once it finishes
  ("Orchestration worker finished · closes in m:ss"), and a filled Keep open button. The copy uses new keys
  `workerAutoClose.stripRunning` / `stripFinished`; upstream's `bannerRunning` / `bannerFinished` stay unused.
- `PaneTopWarningBanner.tsx`: the countdown line (`BannerProgress`) also draws under full strips, not only the
  quiet tone.
- Checked 2026-12-06 in the hidden dev instance over CDP with a Claude and an Antigravity worker: the strip shows
  while running, then counts down from 2:00 after `worker_done`. It shows in the worker's own tab, not the
  coordinator's.

### 23. Connect sessions: live agent sessions aware of each other

Each agent session can see a short brief of what the other live sessions are doing (same workspace first, then
same project, then the rest, including the paired Mac or PC), so the user doesn't have to relay it.

- **Switch:** Resources panel, per machine: **Connect sessions** (host-owned settings `sessionPeersEnabled`,
  default off, and `sessionPeersMutedHandles`). With it on, each terminal row gets a link button to keep that
  session apart (it neither gets the brief nor appears in it). Saved on that machine
  (`use-session-peers-settings.ts`); a machine on an older build shows no switch.
- **Brief:** `orca peers [--hook] [--session <id>] [--json]` (`src/cli/session-peers/`), built from
  `worktree.ps` across paired servers (`readWorktreePsAcrossServers`) by `collectSessionPeers` /
  `capSessionPeerLines` (`src/shared/session-peers/session-peers-brief.ts`). Live: working, blocked or waiting,
  or finished within 45 min in an open terminal. Your own session (by `ORCA_PANE_KEY` / `ORCA_TERMINAL_HANDLE`) is
  left out; capped at 12 lines / 2400 chars. `--hook` prints nothing unless the switch is on and gives up on
  paired machines after 4 s. With `--session`, later briefs list only peers whose status changed (state kept in
  `$TMPDIR/orca-session-peers/`).
- **Delivery:** `fork/hooks/orca-session-peers.sh`, installed by `fork.sh hooks` as a UserPromptSubmit hook for
  Claude Code (`settings.json`) and Codex (`hooks.json`), and as an `orca-session-peers` bundle with a
  PreInvocation hook in `~/.gemini/config/hooks.json` for Antigravity. agy runs PreInvocation before every model
  call, so only calls with `invocationNum` ≤ 1 get the brief, as a `systemMessage` inject step. Set
  `ORCA_SESSION_PEERS=off` in a shell to silence it there.
- **Windows (PC):** `fork/hooks/orca-session-peers.ps1` (same behavior, `-Agent claude|codex|antigravity`), installed
  with `node fork/scripts/pc-install-session-peers.mjs` from the PC's checkout: hook copied to
  `%USERPROFILE%\.orca\fork-hooks\`, the same three hook entries run it through `powershell -File`, and the skill
  is copied into each CLI's `skills` folder.
- **Read deeper / pass a message (on demand):** each brief line ends with `ref: <terminal handle>`.
  `orca peers show <ref> [--messages <n>] [--max-chars <n>]` prints that session's full latest prompt, current tool
  and last reply; `--messages` (≤ 100) adds its last n conversation entries through `agent.read`, and the output
  keeps the newest `--max-chars` (default 8000), so the agent picks the depth instead of pulling a whole context.
  `orca peers send <ref> --text …` types a message into that terminal agent (`terminalSendHandler`, bracketed
  paste), marked as passed on from the sender's session at the user's request; it needs the switch on, and no
  task or result comes back (not orchestration). Both only reach live sessions that are not kept apart, on this
  machine or a paired one (`src/cli/session-peers/session-peers-relay.ts`).
- **Instructions:** skill `fork/skills/session-peers` (status, not instructions; own task first; avoid editing the
  same files; `show` and `send` only when the user asks). Installed with `fork.sh skills`.
- **Limits:** a session kept apart on one machine is still listed in the other machine's briefs. Kiro, Vibe and
  OpenCode get no hook yet; they can run `orca peers`. Chat sessions can be read with `show` but not sent to.

### 24. Shared terminal size follows the machine in use, no "Fit here" prompt

A terminal has one PTY size, so when the Mac views a PC terminal (or the reverse) one machine owns the grid.
Upstream handed the size over on passive events (a pane becoming visible, the window waking, a pane re-binding, any
layout change in a focused window, an instant re-claim) and showed "Sized for another window · Fit here" on the
other machine. Each machine keeps its own OS focus, so two machines flipped it back and forth.

- **Who owns the size:** the machine you are actually using. Typing in a pane (`claimViewportForUserActivity`)
  or a pointerdown in it (listener added in `pane-viewport-claim.ts`) takes it; wheel and scrolling do not.
  `claimPendingVisibleRemoteViewport` only clears its pending flag, and a layout change under
  `remote-desktop-fit` (`pty-resize-geometry.ts`) never claims. Nothing claims from focus or visibility state.
- **The other machine:** `HeldPaneViewportScale` (`terminal-pane/viewport/held-viewport-scale.tsx`, mounted by
  `TerminalPaneMobileDriverPortals.tsx` where the chip was) shrinks the `.xterm` element with a CSS transform so
  the owner's grid fits the pane (never enlarged). The fit code measures the parent's computed size and the font's
  cell size, so the transform does not change proposed grids. The chip, its fixture and its strings are gone.
- **Not changed:** the phone's `mobile-fit` driver lock and banner, and the main-process `RemoteDesktopTerminalFloor`.
- **Verified** in dev paired to the PC with focus emulated: opening the tab and a layout change left the PC at
  141x46 with the view scaled (0.74) and no chip; a click took the size (103x53) and cleared the scale.

### 25. Cross-platform Rust accelerator (`orca-rust-engine`) and Desktop/Windows/Mobile RAM & CPU budget

Replaces Orca's highest-frequency background subprocesses, cold disk scans, and polling loops across macOS,
Windows/WSL, Linux, and Mobile with a zero-C-dependency Rust helper binary (`native/orca-rust-engine`) plus
persistent cache and lifecycle fixes:

- **Fork files:**
  - `native/orca-rust-engine/` (`Cargo.toml`, `.cargo/config.toml`, `build.rs`, `app.manifest`, `src/main.rs`,
    `src/process_metrics.rs`, `src/cow_clone.rs`, `src/git_probe.rs`, `src/hook_client.rs`, `src/usage_scanner.rs`):
    standalone native helper (~490 KB stripped LTO binary) targeting `darwin-{arm64,x64}`, `win32-{x64,arm64}`
    (static CRT `+crt-static`), and `linux-{x64,arm64}` (preferring static `musl`).
    - `process-metrics [--names]` / `darwin-footprints`: Win32 `CreateToolhelp32Snapshot` + `K32GetProcessMemoryInfo`
      - `GetProcessTimes` (<2 ms vs ~1,000 ms + 70 MB `powershell.exe Get-CimInstance`), macOS `libproc`
        `proc_pid_rusage` (~7 ms vs ~500 ms `/usr/bin/top -l 1`), and Linux `/proc`.
    - `cow-clone <src> <dst>`: atomic O(1) Copy-on-Write worktree cache cloning via macOS `clonefile(2)` and Linux
      `ioctl(FICLONE)` (Worktrunk `wt`-style instant `node_modules` / `target` / `.venv` sharing without 50,000-file
      JS `lstat` walks or `df` + `diskutil` + `cp -Rc` spawns).
    - `git-probe <worktreePath>`: zero-spawn `.git`/worktree/HEAD/packed-refs/config `textconv` & `submodule.recurse`
      inspector.
    - `hook-query <delegation-advice|session-peers>`: sub-2 ms loopback HTTP client against `AgentHookServer`
      (plus `<0.1 ms` `session-peers-disabled` marker fast-exit), eliminating two ~570 ms / 36 MB Node CLI cold-starts
      on every agent prompt.
    - `scan-fork-usage`: multi-threaded `std::thread::scope` parallel scanner for uncached Kiro `.json`/`.jsonl` and
      Mistral Vibe `journal/*.jsonl` usage logs.
    - `mcp-lazy-stdio <key> <idleSecs> <cmd> [args...]` (`src/mcp_lazy.rs`): cross-platform lazy on-demand stdio MCP
      wrapper that answers `initialize`, `ping`, `tools/list`, `prompts/list`, and `resources/list` directly from raw
      disk-cached JSON files (`~/.cache/orca-mcp-lazy/<key>/`) at ~5 MB RSS without spawning Node/Python until an
      actual `tools/call` arrives, and terminates the child after `<idleSecs>` (15 m) of inactivity.
  - `config/scripts/fork.sh` (`mobile_build`): runs `./gradlew --stop` immediately after `assembleRelease` so Gradle
    and Kotlin compile daemons never linger at 3–5.5 GB of background JVM RAM on macOS.
  - `config/scripts/native-build/build-orca-rust-engine.mjs`: SHA-256 fingerprinted builder enforcing Windows static
    CRT and Linux `GLIBC_2.31` floor checks.
  - `src/main/rust-engine/rust-engine-binary.ts`: Electron-free async binary locator and runner (`fs/promises` +
    `@orca/process-host`) usable from main, utility processes, worker threads, and `orcad`.
  - `src/main/usage/fork-account-sources-collector.ts`: persists Kiro, Antigravity CLI (including
    `conversation_summaries.db` `step_count` by DB+WAL mtime), Antigravity IDE, and Mistral Vibe mtime stamps across
    60 s `UsageScanWorkerClient` teardowns to `<userDataPath>/orca-fork-account-sources-cache-v1.json`, stopping the
    every-10-minute 3.8 GB cold disk re-read.
  - `src/main/agent-hooks/server/fork-prompt-hook-queries.ts`: loopback `/hook-query/delegation-advice` and
    `/hook-query/session-peers` routes + `session-peers-disabled` marker management.
  - `src/main/git/source-control/comparisons/immutable-oid-diff-cache.ts`: 64-entry / 8M-char `BoundedMap` caching
    commit and resolved-OID branch diffs so historical commits and merge-base comparisons don't re-spawn `git diff`.
- **Hooks in upstream and fork files:**
  - Packaging & build: `package.json` (`build:rust-engine`), `build-native-for-platform.mjs`,
    `ensure-native-runtime.mjs`, `config/electron-builder.config.cjs` (signs `Contents/MacOS/orca-rust-engine` on
    macOS and bundles `resources/bin/orca-rust-engine[.exe]` on Windows/Linux), `config/scripts/fork.sh`,
    `fork/hooks/orca-auto-delegation.sh`, `fork/hooks/orca-session-peers.{sh,ps1}`.
  - Desktop CPU/RAM & Git: `account-usage-collection.ts` (defers startup collection `30 s → 5 m`),
    `delegation-service.ts` (ignores untracked `'System default'` placeholder rows in `refreshDelegationUsageSoon` so
    multi-account usage isn't force-refreshed every 5 minutes), `worktree-apfs-clone.ts` + `worktree-symlinks.ts`,
    `textconv-driver.ts` (skips `git check-attr` when stamped git config defines no `diff.*.textconv`),
    `submodule-paths.ts` (60 s `.gitmodules` `ENOENT` cache), `submodule-restore-recurse.ts`, `branch-diff.ts` +
    `commit-diff.ts` + `git-read-cache-invalidation.ts`, `filesystem-watcher-ignore.ts` (`target` and `.venv` in top-8
    FSEvents kernel exclusions), `workspace-space-repo-scan.ts`, `darwin-process-footprint.ts`,
    `AppWorkspaceShell.tsx` (lazy-mounts `EcosystemWorkspacePage` only when opened),
    `agent-hibernation-coordinator.ts` (skips 60 s PTY sweeps when hibernation is off),
    `terminal-webgl-hidden-retention.ts` (`6 → 2` hidden WebGL contexts), `parcel-watcher-child-launch.ts`
    (`--max-semi-space-size=4`), `session-scanner-service-client-state.ts` (`10 m → 2 m` AI Vault idle timeout),
    `journal-sql-reader-pool.ts` (60 s idle SQLite worker reaper).
  - Windows & WSL: `windows-process-resource-collector.ts`, `windows-conpty-warmup.ts` (`proc.kill()` on warmup exit to
    stop leaking `OpenConsole.exe` + `conoutSocketWorker`), `agent-session-process-identity-probe.ts` and
    `managed-hook-owner-identity.ts` (`readWindowsProcessCreationTime(pid)` O(1) single-PID handle query),
    `local-workspace-platform-port-scanner.ts` (`partitionListenersNeedingMetadata` on Windows `netstat`),
    `filesystem-watcher-wsl.ts` (frame-equality fast skip), `wsl-git-read-environment.ts` +
    `wsl-command-resolution.ts` (forwards `XDG_CONFIG_HOME` / `LD_LIBRARY_PATH` instead of degrading to login shells).
  - Mobile (`mobile/src/`): `MobileForkBackgroundTasksSection.tsx` and `MobileForkEcosystemSection.tsx` (gated on
    active tab + `homeFocused` + foreground `useAppActive()`), `mounted-terminal-lru.ts` (`3 → 2`),
    `bridge-terminal-output-backlog.ts` (`32 MiB → 8 MiB`), `mobile-native-chat-stream-frame.ts`
    (`boundNativeChatWindow` on `snapshot`/`replacement`), `mobile-worker-auto-close.ts` (`useNow(1_000, ticking)`),
    `mobile-web-bundle-fetch.ts` (lazy window buffer allocation + immediate release after inflate).

### 26. Antigravity-styled Universal CLI Studio Shell & Detached Companion Hub (`?app=companion`)

**Studio UI is parked.** Normal desktop windows now use Classic Workbench, even if the old build saved
Studio as the selected shell. There is no Studio switch in the Workbench. Mobile uses the regular
Feed, including bots, desktops and Tasks; new sessions default to Terminal unless Chat was explicitly
selected. Saved sessions, account settings, native-chat tooling and the detached Companion still work.
The complete previous layout is preserved at `archive/unified-studio-2026-12-13` (`6b19907cc6e`).
The implementation notes below describe the parked layout; some code remains for shared chat features.

Makes Orca's primary desktop window a calm, conversation-first 3-column Antigravity-style Studio UI powered by all 44
official CLIs under the hood, while detaching non-IDE operational surfaces (Project Boards/Tasks, OpenClaw & Hermes
Unified Ecosystem, Bots & Rooms, AI Vault, Disk Space, Mobile Pairing) onto a separate connected application route and
standalone Electron window (`Orca Companion`):

- **Fork files:**
  - `src/renderer/src/assets/studio-shell.css`: semantic light/dark Studio tokens (`--studio-canvas`,
    `--studio-sidebar`, `--studio-card`, `--studio-composer`, `--studio-user-bubble`, `--studio-send-accent`) and
    scoped `[data-studio-shell='true']` overrides harmonizing `NativeChatView` across every official CLI.
  - `src/renderer/src/components/studio/` (`studio-ui-store.ts`, `studio-cli-launch.ts`, `StudioSidebar.tsx`,
    `StudioProjectConversations.tsx`, `StudioNewConversationStage.tsx`, `StudioPtyCliConversationView.tsx`,
    `StudioOverviewCard.tsx`, `StudioContextualDrawer.tsx`, `StudioWorkspaceShell.tsx`):
    - **Left Sidebar (`248 px`):** `+ New Conversation`, `Automations`, `Plugins`, `Projects` tree with nested
      conversation threads (2×2 subagent cluster glyph & relative age), standalone `Conversations`, `Settings`, and
      `Hub ↗` launcher.
    - **Center Conversation Canvas:** `project / Conversation Title` breadcrumb + official CLI badge, universal
      official-CLI composer (`Antigravity` `agy acp`, `Claude Code`, `Codex`, `Kiro`, `Mistral Vibe`, `Cursor`,
      `Copilot`, `OpenCode`, `Hermes`, `Grok`, `Aider`, etc., plus `Turbo / Auto / Ask` permission mapping), routing
      the 24 structured/transcript CLIs through `NativeChatView` and the remaining 20 TUI-only CLIs through
      `StudioPtyCliConversationView` backed by their live official CLI PTY.
    - **Right Floating `Overview` Card (`264 px`):** contextual `Review` (diffs), `Files`, on-demand `Terminal`,
      `Quota & Usage`, and `Plugins ›` drawers, above live `Subagents` and `Background Tasks` lists (with an option in
      `⋮` to toggle Classic Workbench).
    - **Universal Official-CLI `/` Slash-Command Suggestions & Execution (`src/shared/studio/studio-cli-slash-catalog.ts`,
      `src/main/ipc/companion-hub/studio-cli-slash-ipc.ts`, `studio-cli-slash-executor.ts`,
      `StudioCliCommandModal.tsx`, `StudioSlashCommandPopover.tsx`, `use-studio-slash-composer.ts`):** surfaces `/`
      slash-command and workspace/personal skill autocomplete across `NativeChatView`, `StudioNewConversationStage`, and
      `StudioPtyCliConversationView` for all 44 official CLIs; intercepts local/print-mode CLI commands (`/usage`,
      `/quota`, `/status`, `/cost`, `/credits`, `/help`, `/changelog`, `/agents`, `/skills`, `/plugin`, `/hooks`,
      `/permissions`, `/doctor`, `/diff`, `/files`, `/terminal`, `/plugins`, `/config`, `/new`) so they execute
      instantly via live quota cards or non-interactive official CLI runs (`agy -p "/<cmd>"`, `claude mcp list`, etc.)
      instead of being sent as billed LLM prose, and enables native `/compact` on `antigravity-acp-launch-spec.ts`.
  - **Dynamic Overview, Visual Progress-Bar Quota Meters, Mid-Session CLI Handover & Pre-Prompt Model Discovery:**
    - `StudioOverviewCard.tsx`, `StudioContextualDrawer.tsx`, `studio-workspace-terminal.ts`: single-slot floating
      Overview overlay (`shadow-floating`) that automatically disappears when opening `Review`, `Files`, `Terminal`,
      `Quota & Usage`, or `Plugins` and returns when closed, hides empty `Subagents` / `Background Tasks` sections when
      idle, and embeds an inline `AccountUsageGauge` health bar.
    - `studio-quota-bars.ts`, `StudioCliCommandModal.tsx`, `StudioProviderQuotaGroup.tsx`, `StudioOverviewCard.tsx`,
      `ProviderIdentityCard.tsx`, `usage-account-limits-model.ts`, `saved-account-usage.ts`,
      `saved-account-usage-wiring.ts`: visual `ProviderIdentityCard` + `UsageBar` (`tone="health"`) progress bars across all CLIs and saved multi-accounts
      (Antigravity, Claude Code, Codex, Kiro, Mistral Vibe, OpenCode, Cursor, Grok, Kimi, ZCode), including live
      `agy usage` CLI table parsing when `RateLimitState` has no active Antigravity buckets. Always attributes and
      surfaces the actually logged-in CLI account first (`Active in CLI` badge, including unsaved live `kiro-cli` /
      `agy` logins via `usageMetadata.account` + `kiro-cli whoami` fallback), pins `StudioOverviewCard`'s inline gauge
      strictly to the active CLI login, and renders all other saved/older vault accounts below in compact minimized
      single-line rows (`Saved accounts (N)`) that expand inline on click.
    - `StudioAgentHandoverMenu.tsx`, `studio-session-handover.ts`, `studio-pty-transcript-cache.ts`: interactive header
      CLI badge (`[Agent ▾]`) and `/handover [cli]` (`/handoff`, `/switch`) command enabling 1-click mid-session
      handover across all 44 CLIs (plus `AgentSessionContinuationDialog` multi-account selection).
    - `StudioAccountPicker.tsx`, `use-studio-cli-accounts.ts`, `NativeChatComposerActions.tsx`, `kiro-accounts.ts`,
      `mistral-accounts.ts`, `mistral-account-service.ts`, `mistral-credential-source.ts`,
      `provider-account-services.ts`: pre-session and mid-session Account dropdown (`[Account ▾]`) in
      `StudioNewConversationStage`, `NativeChatComposerActions`, and `StudioPtyCliConversationView` across all
      multi-account CLIs except Antigravity (`claude`, `codex` / ChatGPT, `kiro`, `mistral-vibe`, `opencode` /
      `opencode2`), showing live quota percentages and retiring idle structured session children on account switches so
      active chats resume seamlessly on the newly selected account.
    - `acp-listing-session-models.ts`, `acp-model-catalog-probe.ts`, `agent-model-catalog-entry.ts`,
      `agent-model-catalog-persistence.ts`, `studio-cli-models.ts`, `studio-cli-models-ipc.ts`,
      `use-studio-cli-models.ts`, `StudioModelPicker.tsx`: preserves ACP configured default model & effort at rest so
      `NativeChatView` shows specific models immediately before prompt 1, and provides pre-prompt model + effort picking
      across all CLIs (including Mistral Vibe `~/.vibe/config.toml` `active_model` + custom `[[models]]`).
    - **Searchable Project Picker, Live Turn Progress, Sidebar Menus & Universal CLI Rewind:**
      - `StudioProjectPicker.tsx`: searchable project & multi-worktree `<Popover>` matching the CLI/Model pickers
        (keyboard navigation, git branch badge, parent-path hint, recency ordering, and `+ Open project folder…`).
      - `src/main/acp/journal/acp-live-turn-activity.ts`, `acp-structured-lane.ts`, `provider-frame-activity.ts`,
        `native-chat-turn-activity.ts`, `use-structured-agent-session-transport-state.ts`: surfaces official protocol
        turn progress (`Starting CLI session…`, reasoning headlines, tool execution, post-tool `Reviewing tool results`,
        subagent coordination, and `Step X/Y · …` plan counters) across ACP, Claude, and Codex CLIs without coupling to
        CLI internals.
      - `StudioSidebarMenus.tsx`, `StudioProjectConversations.tsx`, `StudioWorkspaceShell.tsx`: fixes stuck `::`
        `SubagentClusterGlyph` on completed chats so rows show live working spinners (`::` only when subagents are
        running), amber waiting dots, or relative age; adds `⋯` three-dots buttons and right-click `<ContextMenu>` on
        both Project folders (`New conversation`, `New worktree / branch…`, `Open terminal`, `Open folder`, `Copy path`,
        `Remove project…` via `RemoveFolderDialog`) and Session rows (`Rename`, `Hand over to another CLI…`,
        `Open workspace terminal`, `Open folder`, `Close conversation`) plus double-click inline session rename.
      - `use-universal-cli-rewind-fallback.ts`, `NativeChatRowActionsProvider.tsx`, `NativeChatTranscriptRow.tsx`,
        `NativeChatMessageRow.tsx`, `NativeChatAssistantMessageRow.tsx`, `NativeChatAgentControls.tsx`: exposes `↶ Rewind`
        next to `Copy` on both assistant response bars and user prompt bubbles across all CLIs (native rollback/fork for
        Codex & Claude, plus context-preserved `promptDelivery: 'draft'` rewind for Antigravity, Gemini, Kiro, Mistral
        Vibe, Copilot, and OpenCode), and hides `↑ Scroll this message to top` on short/normal replies.
    - **Host-Separated Studio Sidebar, Persistent Top Tab Strip, `Studio | Terminal` Switch & Chat-First Mobile Overview:**
      - `studio-host-groups.ts`, `StudioRemoteHostSection.tsx`, `StudioSidebar.tsx`, `StudioProjectPicker.tsx`,
        `studio-cli-launch.ts`, `studio-ui-store.ts`: partitions `repos` by `getRepoExecutionHostId(repo)` so the top
        sidebar section lists only native local projects/conversations (`Local Windows` / `Local Mac` / `Local Linux`),
        while paired/SSH/WSL machines render below a clear divider in collapsible per-machine sections with live
        connection dots (`useRuntimeHostStatusSelector`), and `StudioProjectPicker` groups local vs remote projects
        under explicit machine headings.
      - `StudioTopTabStrip.tsx`, `StudioWorkspaceShell.tsx`: keeps a persistent top tab strip visible across active
        sessions and new-session drafts (with per-tab icons, live status indicators, close buttons, `+` new session
        tab, and `+` raw terminal tab), plus a one-click `Studio` | `Terminal` header switcher to flip seamlessly
        between the simplified Studio UI and Classic multi-pane Terminal/Workbench view.
      - `mobile/src/storage/session-view-preferences.ts`, `mobile/src/session/use-mobile-session-view-mode.ts`,
        `mobile/src/home/tabs/MobileForkStudioProjectsSection.tsx`, `mobile/src/home/tabs/MobileHomeFeedTab.tsx`,
        `mobile/src/home/MobileHomeActiveAgents.tsx`: sets mobile `DEFAULT_SESSION_VIEW` to `'chat'` (raw terminal
        stays one tap away) and simplifies the primary Mobile Home screen into a machine-filterable Studio overview of
        live running tasks (`Tasks Going On` + active background workers) and per-machine `Open Projects` (filtering
        out mirrored remote repos so Mac and Windows projects never duplicate).
    - **Mistral Vibe Official ACP (`vibe-acp`), Workspace Folder-Trust Sync & Headless Virtual Screen Fallback:**
      - `src/main/mistral/mistral-vibe-acp-launch-spec.ts`, `mistral-vibe-acp-dialect.ts`, `acp-launch-registry.ts`,
        `acp-select-choices.ts`, `acp-instructions.ts`, `agent-session-setup-commands.ts`,
        `agent-chat-permission-support.ts`, `agent-session-option-catalog-mistral-vibe.ts`,
        `agent-session-option-catalog.ts`, `native-chat-agent-profiles.ts`, `bot-types.ts`, `bot-skill-projects.ts`,
        `structured-chat-naming-runtime.ts`, `studio-cli-launch.ts`, `studio-cli-models-ipc.ts`: wires `mistral-vibe`
        onto its official `vibe-acp` (3.1+) structured ACP native-chat server (full chat bubbles, tool cards, live
        progress, `/compact`, form question elicitations, `ask / accept-edits / smart-approve / auto-approve` permission
        modes, `low / high / max` thinking levels, and instant session-free `model_catalog_cache.json` model discovery).
      - `src/main/mistral/vibe-trusted-folders.ts` (`vibe-trusted-folders.test.ts`), `spawn-host-env.ts`: atomically
        syncs opened Orca workspace folders and git repo roots into `$VIBE_HOME/trusted_folders.toml` (while honoring
        `untrusted = [...]` and skipping `$HOME` / scratch dirs) so neither `vibe-acp` nor terminal `vibe` halts on
        interactive folder-trust prompts.
      - `StudioPtyCliConversationView.tsx`: replaces regex ANSI stripping with an `@xterm/headless` 2D virtual screen
        buffer (`readTerminalContextText`) plus one-click quick keys (`Enter`, `1`, `2`, `y`, `n`, `Esc`) so genuinely
        TUI-only CLIs (`aider`, `openclaw`, etc.) never garble cursor redraws, spinners, or box-drawing dialogs.
  - `src/shared/ui-chrome/companion-route.ts`, `src/main/window/companion-hub-window.ts`,
    `src/main/ipc/companion-hub/companion-hub-ipc.ts`, `src/preload/api/window-ui/companion-hub-bridge.ts`,
    `src/renderer/src/components/companion-hub/CompanionHubShell.tsx`,
    `src/renderer/src/app-shell/StudioOrCompanionShellGate.tsx`: detached `Orca Companion` route
    (`?app=companion&section=boards|ecosystem|bots|vault|space|mobile`) and standalone `BrowserWindow` sharing live IPC
    and runtime state with Studio.
- **Hooks in upstream files:**
  - `src/renderer/src/assets/main.css`, `src/renderer/src/app-shell/AppWorkspaceShell.tsx`,
    `src/renderer/src/components/status-bar/StatusBar.tsx`,
    `src/renderer/src/components/tab-group/TabGroupSplitLayout.tsx`,
    `src/renderer/src/components/terminal/workbench/TerminalTitlebarTabs.tsx`, `src/preload/api-types.ts`,
    `src/preload/index.ts`, `src/main/ipc/ui.ts`, `src/main/ipc/register-core-handlers/register-core-handlers.ts`,
    `src/main/startup/main-window/main-process-i18n-menu.ts`.

### Upstream gate notes (main-process rules)

- Fork main-process code uses only `fs/promises` (upstream's `main-sync-fs` ratchet). The Kiro vault store is
  async like upstream's Antigravity store.
- The account usage ledger has no fixed interval timer: it collects once at startup, then after usage scans and
  on window focus, at most every 10 minutes (`collectAccountUsageAfterActivity`, upstream's recurring-timer rule).
- `config/main-blocking-helper-baseline.txt` carries fork rows marked `# fork:`. Each one reaches an upstream
  entry-path `existsSync` (SQLite reader worker, usage scan worker, Antigravity credential backend), not new
  blocking code. Drop a row if upstream makes that helper async.
- Kiro's Accounts search entries live in `accounts-kiro-search.ts`, appended in
  `settings-navigation-capability-sections.ts`; `accounts-search.ts` is upstream's. The Accounts pane renders
  `KiroAccountsPaneSection` (`accounts-pane-kiro-section.tsx`). Codex's pinned-account launch reuses
  `mirrorSystemInto` in `runtime-home-service-managed-home.ts`.

## Upstream tracking (cutoff & selective porting)

Full upstream merges are retired as of cutoff commit `fd05416de7c9` (`fork/UPSTREAM_CUTOFF`, 2026-11-25).
Instead, every 2–3 days (manually triggered):

1. **Inspect new upstream commits:** run `config/scripts/fork.sh upstream-check` (fetches `upstream` and lists
   `$(cat fork/UPSTREAM_CUTOFF)..upstream/main --oneline --no-merges`).
2. **Triage selectively:**
   - **Skip** upstream churn, telemetry, UI experiments, or refactors we do not need.
   - **Cherry-pick** small self-contained fixes, model/provider updates, or security patches (`git cherry-pick -x <sha>`).
   - **Port / re-implement natively** larger features we want by inspecting `git show <sha>` / `git diff <cutoff>..upstream/main -- <path>`
     and implementing them cleanly on top of our own fork architecture (avoiding merge-conflict resolution and unwanted upstream drift).
3. **Advance the cutoff watermark:** update `fork/UPSTREAM_CUTOFF` to the reviewed `upstream/main` commit SHA and
   document any ported features in `FORK.md` in the same commit.
4. **Verify & ship:**
   - `pnpm check:changed --base=origin/main --maxWorkers=2 --timeout=120` (and `--base=$(cat fork/UPSTREAM_CUTOFF)` when touching shared/fork baselines).
   - `config/scripts/fork.sh build`, then (after quitting Orca) `config/scripts/fork.sh install`.
   - Rebuild/reinstall the Android app (`fork.sh mobile-build` + `fork.sh mobile-install`) whenever native Expo/Android code changes; web-shell screen updates under `/h/[hostId]/*` bundle automatically inside desktop `fork.sh build`.
5. **Compatibility notes:**
   - Because desktop and mobile APKs are built together from this repo, direct LAN/Tailscale mobile control stays self-contained; watch upstream cloud-relay / protocol changes only if using stablyai's cloud relay.
   - `src/shared/rpc-contract/rpc-params-catalog.generated.ts`: always regenerate via `pnpm run generate:rpc-params-catalog`; never hand-edit.
   - Comments starting with `Fork:` in upstream-origin files mark fork-owned hooks so they remain easy to locate.

### Review log

- **2026-12-05** (`82e701285e37..1878b6fa63d`, 1,362 commits, no full merge). Headless orchestration for Antigravity was
  already shipped as §17 (verified: installed build `2fc7c547bb1`, live setting `headless`, `agy -p` run OK). Upstream
  `5aa6d461f29` (re-enable agy headless print mode for commit messages/avatars) is already the fork's behaviour: the
  retirement it undoes (`09e3eb6a3a8`) never landed here.
  - Ported: `1e933fbcf01` file:// guest isolation (request-gate file guard, paired/remote `browser.goto`/`tabCreate`
    refuse `file:`). Not its Agent Browser Use toggle: §14's opt-in (`assertInternalBrowserAllowedForAgent`) covers it.
  - Deferred (conflict chains through code the fork never merged; each needs a native re-implementation):
    `df138866e38` (hash pairing tokens at rest; touches the bearer-token auth path the paired phone uses; file is 0600),
    `7c4d53725c6` (Approve for me in agy chats; depends on the mobile i18n rewrite), `21bd8e5ab75`, `68d82c520c6`,
    `cce58aadb6e`, `24e55a682b8`, `447a480802a` (Antigravity chat/orchestration extras; check against §14/§17 first),
    `14644bff773` (compact idle Claude chats before cache expiry), `4f8d215e1ec`, `787f76ab68f`, `a6b520bacc2`,
    `c293e93d2e2`, `e1e02d7499c`, `272f5641458`, `a65da6b5d91`, `e19c3d673f5` (native-chat features).
  - Gate for any agy port: only through `agy -p`, or behind `antigravity.delegationMode === 'orca'` (§17 promises no
    rotation and no direct OAuth calls in headless mode); `89e214cfd94`, `8ab71e14123` overlap §2 and are skipped.
  - Skipped: Rust PTY host / Bun orcad series, E′ tab redesign `86fa8fd930e`, WSL relay, pele Mermaid, Gemini CLI /
    Reasonix / DeepSeek / Copilot agents, bots PR-watch, managed profiles, Delete Orca account, other fixes.
- **2026-12-02** (`fd05416de7c9..82e701285e37`, 2,291 commits, no full merge): ported `52a5ff8a887` (stop pinning terminal
  reattach snapshots, drop the 4 GB V8 heap override). Skipped: the Rust `orca-terminal-host` daemon series
  (`7307d4484de` and related), `f7f596c96f1` and its revert.
- **2026-12-02, follow-up ports** (re-implemented on `main`, oldest first):
  - `32b52764df1` + `54e5a486488` (Claude Monitors out of background-task rows) → `44cd9d62609`. The Monitor flag
    lives on `ClaudeToolOriginRegistry.isMonitorCall` (not a separate translator callback) to keep the journal
    translator under 300 lines. No `adoptKept` test: the fork has no kept-agent reattach.
  - `2eb162f4372`, `372cfc52c8f`, `82e701285e3` (usage-limit reset labels, hold continuation while the limited agent
    owes work, restart an idle usage-limited agent on the next send) → `6356b150137`. Layout differs from
    upstream: account moves + the open-work check live in `structured-agent-session-usage-limit-account-moves.ts`
    and the per-pass launch-home/reading cache in `structured-agent-session-usage-limit-pass-reads.ts`; the early
    send re-check is `UsageLimitAccountHolds.stillDue`. No saved-account moves (upstream's
    `usage-limit-saved-accounts` is not in the fork).
  - `9c75c6285cc` (attribute usage and plans by the reading's account) → `7e2043f40f3`. Fork keeps its own account
    list (no `SavedAccountList`), its Claude OAuth fetch without proxy options, and the Codex sign-in warning in
    `settings/accounts/codex/codex-account-auth-warning.ts`; `hostUsageReadingAccount()` builds host slots.
  - `be8620deca4`: only the pool-label index → `56134406b26`. Deferred: the isolated Antigravity usage fetch lane
    and Windows agy discovery (need upstream's rate-limit service lane refactor).
  - `f5926c5f305` (Antigravity sign-in refresh across chats) → `51ebf3a3208`. Not ported: restarting idle agy chats
    on a new login, the agy login-change watch, hiding stale usage-limit recovery rows (missing stop-view /
    subagent-sheet plumbing); the sign-in baseline is component state, not upstream's view memory.
  - Still deferred: `9fb5971846c` (status-bar usage consent scoping — the fork has no Antigravity usage consent
    dialog), `43e8b879830` (resume backend/model guard + bounded catch-up history — builds on upstream's kept-agent
    reattach, `acp-kept-agent.ts`), `845a49fdab0` (streaming checkpoint throttling, optional).
