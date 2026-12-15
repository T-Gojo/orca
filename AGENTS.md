# Checks

- **Gate**: `pnpm check:changed` runs format, lint, typecheck, the tests that import your changes, and the ratchets your paths select, and prints only failures. Run it once when you are done editing (and again after a rebase or fix), then push. A pass is cached, so don't rerun it "to be sure", and don't also run `pnpm tc`, `pnpm lint`, or the full suite. Never `--no-verify`.
- **While iterating**: run only what you touched: `pnpm test <file.test.ts> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `pnpm exec oxlint <files>`, `pnpm exec oxfmt --write <files>`. Transitive tests and the full suite are CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- Run checks in the foreground with `timeout 900`. Don't background them and poll with `sleep`.
- Stacked PRs: `ORCA_CODE_QUALITY_BASE=<ref>` or `--base=<ref>`; `--base=HEAD` covers only uncommitted edits.
- CI: `gh pr checks --watch` or `gh run watch <id> --compact --exit-status` (no polling). Read failures with `gh run view <id> --log-failed`; for long logs, filter with `grep -nE "error|FAIL|✗"` instead of tailing.

# Repo Rules

- Ensure main is always releasable
- Never break the CI. If it's broken, merge fixes.
- **Tests are the exception.** Prove a change by running it (app via CDP screenshot, CLI, script), not by committing a test. Commit one only for logic where a silent regression is costly: parsers/codecs/round-trips, security boundaries (escaping, path traversal, auth, crypto), persistence/migrations/data loss, concurrency or state-machine invariants, cross-platform paths. It must call real code with minimal mocks, hardcode its expectations, and fail if the fix is reverted; prefer one invariant over many examples. Never test UI behavior ("button does X"), wiring/IPC glue, mock calls, copy, constants, or timing. Critical user flows belong in the golden E2E journeys (`tests/e2e/golden-journeys`), not unit tests. Delete low-value tests you touch instead of updating them. Perf contracts: `*.performance.test.*` only ([rules](./docs/agents-md-refs/test-antipatterns.md#perf-contracts)); more in [anti-patterns](./docs/agents-md-refs/test-antipatterns.md).

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `ORCA_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use the `$electron` skill and Playwright CDP for rendered Orca UI checks. Do not use computer-use for Orca UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).

# Code Style

## Reuse Before Reimplementing

Before writing new logic at any scale extend or generalize it instead of building a parallel version.

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

## File and Module Naming

Never use vague names like `helpers`, `utils`, `common`, `misc`, or `shared-stuff` for files, folders, or modules. They carry zero info and tend to become dumping grounds. Name files after what they _actually_ contain — prefer the concrete domain concept (e.g. `tab-group-state.ts`, `terminal-orphan-cleanup.ts`) over the generic role (`tabs-helpers.ts`, `terminal-utils.ts`). If you find yourself reaching for `helpers`, the file probably has more than one responsibility and should be split, or there's a better name hiding in the code that describes what the functions operate on.

# First Class Citizens

Every change must consider these areas:

1. Cross-Platform Support (mac/linux/windows)
   - Guard platform-specific behavior at runtime; use platform-aware shortcuts, paths, and existing process wrappers. Before changing platform-specific code, processes, shells, shortcuts, paths, or native modules, read [`docs/agents-md-refs/cross-platform-support.md`](./docs/agents-md-refs/cross-platform-support.md).
2. Remote hosts
   - Features should work locally and on remote hosts
3. Mobile
4. Folder Workspaces
   - Don't assume every workspace is a git worktree.

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).

# Fork Workflow (T-Gojo/orca)

- **Remotes & branch:** `origin` is `T-Gojo/orca` (push here, all work on `main`). `upstream` is `stablyai/orca` — **never push to `upstream`** and **never rebase `main`**.
- **Source of truth:** read [`FORK.md`](./FORK.md) before modifying fork features (§1–§26) and update it in the same commit as any new fork feature or upstream port. Archived/parked work lives on `archive/unified-studio-2026-12-13` (Studio shell parked) and `archive/hermes-openclaw-2026-12-16` (§16 custom Hermes/OpenClaw integration removed).
- **Node 24 required:** always prepend `export PATH=/opt/homebrew/opt/node@24/bin:$PATH` before `pnpm` or `git commit` (hooks fail on newer Node).
- **Upstream tracking (cutoff & selective porting):** full upstream merges are retired as of the SHA recorded in [`fork/UPSTREAM_CUTOFF`](./fork/UPSTREAM_CUTOFF). When asked to check upstream (typically every 2–3 days manually), run `config/scripts/fork.sh upstream-check`, review commits since `fork/UPSTREAM_CUTOFF`, selectively cherry-pick small clean fixes or re-implement desired features natively on `main`, and advance `fork/UPSTREAM_CUTOFF` in the same commit.
- **Gates & conventions:** run `pnpm check:changed --base=origin/main --maxWorkers=2 --timeout=120` before pushing (use `--maxWorkers=2` to stay gentle on the external USB SSD). Keep upstream-origin file edits to concise `// Fork:` hooks with logic in fork-owned modules; append new RPC methods at the **end** of method arrays and regenerate `rpc-params-catalog.generated.ts` via `pnpm run generate:rpc-params-catalog`; never commit credentials or fake OAuth secrets.
- **Auto-deploy & install (no confirmation needed):** after development and passing `pnpm check:changed`, agents are authorized to directly build and install new Orca apps and updates across all connected devices **without asking for confirmation**:
  - **macOS (`/Applications/Orca.app`):** run `config/scripts/fork.sh build` (must keep `"Orca Fork Local Signing"`), `osascript -e 'tell application "Orca" to quit'`, wait for `/Applications/Orca.app/Contents/MacOS/Orca` to exit, `config/scripts/fork.sh install`, and `open -g /Applications/Orca.app` (relaunches without stealing focus).
  - **Paired Windows PC (`DESKTOP-26MMIGB`):** after pushing `origin/main`, run `git pull --ff-only origin main` in `C:\Users\Prasanna\Desktop\MainCodeBase\orca` and execute `fork/scripts/pc-orca-rebuild.ps1` via a one-off `Interactive`/`Limited` scheduled task `OrcaBuild` (quits, builds, packages `dist\win-unpacked\Orca.exe`, and relaunches; see [`FORK.md`](./FORK.md) §21).
  - **Connected Mobile (ADB):** run `config/scripts/fork.sh mobile-build && config/scripts/fork.sh mobile-install` onto connected ADB phones without confirmation.
