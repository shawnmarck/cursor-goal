# Security Policy

## Reporting vulnerabilities

Please report security issues privately (do not open a public issue for exploitable bugs). Open a GitHub security advisory or contact the maintainers directly.

## Trust model

cursor-goal executes code and shell commands on your machine. Understand what runs and when.

### Verify commands

| Config file | Runs when |
|-------------|-----------|
| `~/.cursor/goal.config.json` | Workspace is trusted for user commands (see below) |
| `.cursor/goal.config.json` | Only when `"verify_trusted": true` after you review the file |

**Untrusted workspaces:** If a project contains `.cursor/goal.config.json` without `verify_trusted: true`, user-level `verify_commands` are skipped by default. This limits the risk of running your usual verify commands (for example `npm test`) inside a repository you have not reviewed.

To trust a workspace for user commands:

- Set `"verify_trusted": true` in the project's `.cursor/goal.config.json` after review, or
- Add the workspace path to `trusted_workspaces` in your user config, or
- Set `"verify_user_in_untrusted_workspaces": true` in your user config (applies everywhere — use with care).

Verify commands run with the workspace as the current working directory. A malicious repository can influence anything executed via shell metacharacters or project scripts invoked by your commands.

### Project config overrides

Project-level loop settings (`max_turns`, `judge`, `fail_open`, `continuation_sentinel`, `max_consecutive_parse_failures`) apply only when `verify_trusted: true`. This prevents an untrusted repo from changing judge models, turn limits, or continuation behavior without your opt-in.

### Install modes

- **`./install.sh` (copy)** — Recommended. Installs a snapshot into `~/.cursor`.
- **`./install.sh --symlink`** — Development only. The checked-out repo directly supplies hook code on every agent turn.

### Hooks and state

- Hooks read stdin JSON from Cursor and write stdout JSON back.
- Goal state is stored in `~/.cursor/goal/state.json` (outside the project tree).
- Scratchpad files live at `.cursor/goal/scratchpad.md` per project.

## Privacy and data sent to Cursor

When a goal is active, the **stop hook** may invoke the Cursor Agent CLI (`agent`) as a judge. The following are included in the judge prompt:

- Goal condition and subgoals
- Verify command results (stdout/stderr excerpts)
- Scratchpad excerpt (last ~3000 characters)
- Truncated last assistant message from the conversation transcript

Data is sent to Cursor models through the Agent CLI using your Cursor account. cursor-goal does not call external LLM APIs directly. Review Cursor's privacy policy for how model providers handle prompt data.

Verify commands and hook scripts otherwise run locally and do not upload project source unless your configured commands or the judge prompt include it.

## Safe defaults

- `verify_trusted` defaults to `false` in the template project config.
- `verify_user_in_untrusted_workspaces` defaults to `false`.
- Empty `continuation_sentinel` values are rejected; the built-in `[goal-continue]` default is used instead.
