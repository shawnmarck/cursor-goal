---
name: goal
description: >-
  Set a standing goal the agent pursues across turns until a judge confirms
  completion. Use for /goal, autonomous iteration, grind until tests pass,
  Ralph-loop style work, or persistent objectives. Subcommands: status, pause,
  resume, clear, subgoal.
disable-model-invocation: true
---
# Goal — persistent pursuit loop

You are running the **cursor-goal** skill. The stop hook judges each turn and auto-continues until the goal is done, paused, or the turn budget is exhausted.

## Parse the invocation

The user's message is the `/goal` arguments (everything after `/goal`).

| User input | Action |
|------------|--------|
| `/goal` or empty after skill name | **status** |
| `status` | **status** |
| `pause` | **pause** |
| `resume` | **resume** |
| `clear`, `stop`, `cancel` | **clear** |
| `subgoal <text>` | **subgoal add** |
| `subgoal` (alone) | **subgoal list** |
| `subgoal remove N` | **subgoal remove** |
| `subgoal clear` | **subgoal clear** |
| anything else | **set** new goal with that text as the condition |

## Step 1 — Always run the CLI first (required)

Determine `WORKSPACE` = absolute path to the project root (use workspace root, not a subfolder).

Run exactly one of these **before any other work**:

```bash
# Set new goal (replace CONDITION with the user's condition text, shell-escaped)
node "$HOME/.cursor/hooks/goal-cli.mjs" set --workspace "$WORKSPACE" --condition "CONDITION"

# Status
node "$HOME/.cursor/hooks/goal-cli.mjs" status --workspace "$WORKSPACE"

# Pause / resume / clear
node "$HOME/.cursor/hooks/goal-cli.mjs" pause --workspace "$WORKSPACE"
node "$HOME/.cursor/hooks/goal-cli.mjs" resume --workspace "$WORKSPACE"
node "$HOME/.cursor/hooks/goal-cli.mjs" clear --workspace "$WORKSPACE"

# Subgoals
node "$HOME/.cursor/hooks/goal-cli.mjs" subgoal --workspace "$WORKSPACE" --text "CRITERION"
node "$HOME/.cursor/hooks/goal-cli.mjs" subgoal list --workspace "$WORKSPACE"
node "$HOME/.cursor/hooks/goal-cli.mjs" subgoal remove --workspace "$WORKSPACE" --index N
node "$HOME/.cursor/hooks/goal-cli.mjs" subgoal clear --workspace "$WORKSPACE"
```

Show the CLI stdout to the user (status lines like `⊙ Goal set`).

## Step 2 — If setting a new goal, work immediately

When the action is **set** (new condition):

1. Ensure `.cursor/goal/scratchpad.md` exists (CLI creates it).
2. **Start working on the goal in this same turn** — do not ask the user to confirm.
3. Write effective conditions:
   - One measurable end state (tests pass, PR open, file exists, etc.)
   - How to verify (which commands)
   - Constraints that must not change
4. Each turn: update `.cursor/goal/scratchpad.md` with progress under `## Progress`.
5. Only set scratchpad `## Status` to `DONE` when you have run verify commands and have evidence.
6. Do **not** ask "should I continue?" — the stop hook auto-continues.

## Step 3 — Control commands only

For **status**, **pause**, **resume**, **clear**, and **subgoal** commands: run the CLI, show output, and **stop** unless the user also asked you to keep working.

## How completion works

After each agent turn:

1. **Verify commands** from `.cursor/goal.config.json` (project, requires `verify_trusted: true`) or `~/.cursor/goal.config.json` (user; skipped in untrusted workspaces unless you opt in) run automatically in the stop hook.
2. **Judge** (`gpt-5.5-high-fast` by default) evaluates goal + subgoals + transcript. Completion always requires a judge verdict.
3. If not done and under budget → `[goal-continue]` follow-up is auto-submitted.
4. Your messages preempt the loop; the judge runs again after your turn.

## User-visible status format

```
⊙ Goal set (20-turn budget): <condition>
↻ Continuing toward goal (3/20): <reason>
✓ Goal achieved: <reason>
⏸ Goal paused — 20/20 turns used. Use /goal resume.
```

## Writing good conditions

```
all unit tests pass (pytest -q exits 0) and npm run lint passes; do not change files outside src/
```

Optional inline budget: `... or stop after 15 turns` (also configurable via goal.config.json).

## Scratchpad template

Keep `.cursor/goal/scratchpad.md` updated:

```markdown
# Goal
<condition>

## Subgoals
- [ ] ...

## Progress
### Turn N
<what you did, command results>

## Status
IN_PROGRESS | DONE
```

## Do not

- Skip the CLI setup step
- Mark DONE without evidence
- Ask the user whether to continue when a goal is active
- Replace an active goal mid-run without the user running `/goal clear` first
