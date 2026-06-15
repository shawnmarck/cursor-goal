# cursor-goal

Persistent `/goal` pursuit loop for Cursor — Hermes-style control plane with Claude-style judge separation, built on skills + stop hooks.

Licensed under the [MIT License](LICENSE).

## Prerequisites

| Requirement | Notes |
|-------------|-------|
| **Cursor** | Agent mode with hooks enabled (`sessionStart`, `beforeSubmitPrompt`, `stop`) |
| **Node.js** | 18+ (runs hook scripts and smoke tests) |
| **jq** | Used by `goal-context.sh` and installer hook merging |
| **bash** | Installer and `goal-context.sh` |
| **Cursor Agent CLI** | `agent` on `PATH` (typically `~/.local/bin/agent`) for the judge |

**Supported platforms:** Linux, macOS, and WSL on Windows. Native Windows shells are not tested.

## Install

```bash
git clone https://github.com/shawnmarck/cursor-goal.git
cd cursor-goal
./install.sh              # copies into ~/.cursor (recommended)
./install.sh --symlink    # symlinks from repo (development only)
```

Restart Cursor after install (or wait for hooks hot-reload).

## Usage

In **Agent** chat:

```
/goal all tests pass and lint is clean
/goal status
/goal pause
/goal resume
/goal clear
/subgoal also update the changelog
```

The agent starts working immediately. After each turn, verify commands run and a **judge model** (`gpt-5.5-high-fast` by default) decides whether to auto-continue.

## Configuration

**User defaults:** `~/.cursor/goal.config.json`

**Per-project overrides:** `.cursor/goal.config.json`

```json
{
  "max_turns": 20,
  "judge": { "model": "gpt-5.5-high-fast" },
  "verify_trusted": true,
  "verify_commands": [
    "pytest -q",
    "npm test"
  ],
  "fail_open": true
}
```

### Judge model

The default judge model is `gpt-5.5-high-fast`. Override it in `goal.config.json` under `judge.model`. The model must be available to your Cursor Agent CLI subscription. If the judge returns unparseable output repeatedly, the goal pauses after `max_consecutive_parse_failures` (default 3).

### Verify commands (security)

`verify_commands` run automatically on every agent turn via the stop hook. Treat them like `npm` scripts or a `Makefile` target — they execute shell commands in your project directory.

| Source | Trust model |
|--------|-------------|
| `~/.cursor/goal.config.json` | Trusted only when the workspace is trusted (see below) |
| `.cursor/goal.config.json` in a repo | **Opt-in only** — set `"verify_trusted": true` after reviewing the commands |

**User commands in untrusted workspaces:** By default, user-level `verify_commands` do **not** run when a project has `.cursor/goal.config.json` without `verify_trusted: true`. This prevents a malicious repo from influencing commands that execute in its directory. To allow user commands anyway, set `"verify_user_in_untrusted_workspaces": true` in your user config, or add the workspace path to `trusted_workspaces`.

**Project loop settings** (`max_turns`, `judge`, `fail_open`, `continuation_sentinel`, `max_consecutive_parse_failures`) apply from project config only when `verify_trusted: true`.

Without `verify_trusted: true`, project-level verify commands and loop overrides are skipped. Simple commands like `pytest -q` run without a shell when possible; pipes, redirects, and `&&` still use a shell.

See [SECURITY.md](SECURITY.md) for the full trust model.

### `fail_open`

When `fail_open` is `true` (default), judge transport or parse errors allow the loop to keep trying until the turn budget or parse-failure limit is hit. When `false`, any judge error pauses the goal immediately.

### Scratchpad

Each goal uses `.cursor/goal/scratchpad.md` for progress notes. Add this path to your project's `.gitignore` if you do not want scratchpad state committed:

```
.cursor/goal/scratchpad.md
```

## Privacy and data flow

On each agent turn with an active goal, cursor-goal runs **locally**:

1. **Verify commands** — your configured shell commands in the workspace directory.
2. **Judge** — invokes the Cursor Agent CLI (`agent -p --mode ask`) with:
   - Goal condition and subgoals
   - Verify command stdout/stderr summary
   - Last ~3000 characters of `.cursor/goal/scratchpad.md`
   - Truncated last assistant message from the transcript

Goal text and verify output are sent to Cursor's models via the Agent CLI using your Cursor authentication. Nothing is sent to third-party APIs outside Cursor. See [SECURITY.md](SECURITY.md) for details.

## How it works

| Component | Role |
|-----------|------|
| `skills/goal` | Parses `/goal`, runs CLI, kicks off work |
| `hooks/goal-gate.mjs` | Stop hook: verify → judge → `followup_message` |
| `hooks/goal-prompt.mjs` | Preempt on user messages; parse `/goal` text commands |
| `hooks/goal-context.sh` | Session start: inject active goal context |
| `hooks/goal-cli.mjs` | State CRUD in `~/.cursor/goal/state.json` |
| `agent -p --mode ask` | Judge via Cursor models (no external API) |

Completion always requires a judge verdict — scratchpad `DONE` alone is not enough.

## Uninstall

```bash
./uninstall.sh
```

Removes hooks, skill, and tracked lib files. Keeps `goal.config.json` and `~/.cursor/goal/state.json`.

## Limitations

- Stop-hook loops are **local IDE / CLI only** (Cursor cloud agents do not run `stop` hooks yet).
- Judge uses the `agent` CLI with your Cursor auth.

## Development

```bash
node tests/smoke.test.mjs
```

Use `./install.sh --symlink` while editing files in `src/` so changes are picked up immediately.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues per [SECURITY.md](SECURITY.md).
