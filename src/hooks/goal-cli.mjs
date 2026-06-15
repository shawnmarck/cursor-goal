#!/usr/bin/env node
/**
 * cursor-goal CLI — state management for /goal skill and hooks.
 */
import { loadConfig } from '../lib/config.mjs';
import {
  MAX_CONDITION_LENGTH,
} from '../lib/constants.mjs';
import { ensureScratchpad } from '../lib/scratchpad.mjs';
import {
  bindWorkspaceGoal,
  clearGoal,
  getGoal,
  incrementTurn,
  markDone,
  pauseGoal,
  resumeGoal,
  saveGoal,
  setGoal,
} from '../lib/state.mjs';

function parseArgs(argv) {
  const args = [...argv];
  const command = args.shift() ?? 'help';
  const opts = {
    conversationId: null,
    workspace: process.cwd(),
    condition: null,
    index: null,
    text: null,
    json: false,
  };
  const positional = [];

  while (args.length) {
    const arg = args.shift();
    if (arg === '--conversation-id') opts.conversationId = args.shift();
    else if (arg === '--workspace') opts.workspace = args.shift();
    else if (arg === '--condition') opts.condition = args.shift();
    else if (arg === '--index') opts.index = Number(args.shift());
    else if (arg === '--text') opts.text = args.shift();
    else if (arg === '--json') opts.json = true;
    else positional.push(arg);
  }

  if (!opts.condition && positional.length) {
    opts.condition = positional.join(' ');
  }

  return { command, opts };
}

function printJson(data, compact = false) {
  const payload = compact ? JSON.stringify(data) : JSON.stringify(data, null, 2);
  process.stdout.write(`${payload}\n`);
}

function formatStatus(goal) {
  if (!goal) return 'No active goal.';
  const status = goal.status;
  const turns = `${goal.turns_used}/${goal.max_turns}`;
  const lines = [
    `⊙ Goal (${status}, ${turns} turns)`,
    goal.condition,
  ];
  if (goal.subgoals?.length) {
    lines.push('Subgoals:');
    goal.subgoals.forEach((s, i) => lines.push(`  ${i + 1}. ${s}`));
  }
  if (goal.last_reason) lines.push(`Last judge: ${goal.last_reason}`);
  return lines.join('\n');
}

function resolveGoal(opts) {
  let goal = getGoal(opts.conversationId, opts.workspace);
  if (!goal && opts.conversationId && opts.workspace) {
    goal = bindWorkspaceGoal(opts.conversationId, opts.workspace);
  }
  return goal;
}

function handleSet(opts) {
  const condition = (opts.condition ?? '').trim();
  if (!condition) {
    printJson({ ok: false, error: 'Condition required' });
    process.exit(1);
  }
  if (condition.length > MAX_CONDITION_LENGTH) {
    printJson({ ok: false, error: `Condition exceeds ${MAX_CONDITION_LENGTH} chars` });
    process.exit(1);
  }

  const config = loadConfig(opts.workspace);
  const goal = setGoal({
    conversationId: opts.conversationId,
    workspaceRoot: opts.workspace,
    condition,
    maxTurns: config.max_turns,
    verifyCommands: config.verify_commands,
  });
  ensureScratchpad(opts.workspace, condition, []);
  printJson({ ok: true, message: `⊙ Goal set (${goal.max_turns}-turn budget)`, goal });
  process.stdout.write(`${formatStatus(goal)}\n`);
}

function handleStatus(opts) {
  const goal = resolveGoal(opts);
  if (!opts.json) {
    process.stdout.write(`${formatStatus(goal)}\n`);
  }
  printJson({ ok: true, goal }, opts.json);
}

function handlePause(opts) {
  const goal = resolveGoal(opts);
  if (!goal) {
    process.stdout.write('No active goal to pause.\n');
    return;
  }
  pauseGoal(goal, 'Paused by user');
  saveGoal(opts.conversationId, opts.workspace, goal);
  process.stdout.write('⏸ Goal paused.\n');
}

function handleResume(opts) {
  const goal = resolveGoal(opts);
  if (!goal) {
    process.stdout.write('No goal to resume.\n');
    return;
  }
  resumeGoal(goal);
  saveGoal(opts.conversationId, opts.workspace, goal);
  process.stdout.write(`▶ Goal resumed (0/${goal.max_turns} turns).\n`);
}

function handleClear(opts) {
  clearGoal(opts.conversationId, opts.workspace);
  process.stdout.write('✓ Goal cleared.\n');
}

function handleSubgoalAdd(opts) {
  const text = (opts.text ?? opts.condition ?? '').trim();
  const goal = resolveGoal(opts);
  if (!goal) {
    process.stdout.write('No active goal. Set one with /goal first.\n');
    process.exit(1);
  }
  if (!text) {
    process.stdout.write('Usage: subgoal add <text>\n');
    process.exit(1);
  }
  goal.subgoals = goal.subgoals ?? [];
  goal.subgoals.push(text);
  saveGoal(opts.conversationId, opts.workspace, goal);
  process.stdout.write(`+ Subgoal ${goal.subgoals.length}: ${text}\n`);
}

function handleSubgoalList(opts) {
  const goal = resolveGoal(opts);
  if (!goal?.subgoals?.length) {
    process.stdout.write('No subgoals.\n');
    return;
  }
  goal.subgoals.forEach((s, i) => process.stdout.write(`${i + 1}. ${s}\n`));
}

function handleSubgoalRemove(opts) {
  const goal = resolveGoal(opts);
  if (!goal?.subgoals?.length) return;
  const idx = (opts.index ?? 0) - 1;
  if (idx < 0 || idx >= goal.subgoals.length) {
    process.stdout.write('Invalid subgoal index.\n');
    process.exit(1);
  }
  const removed = goal.subgoals.splice(idx, 1)[0];
  saveGoal(opts.conversationId, opts.workspace, goal);
  process.stdout.write(`- Removed subgoal: ${removed}\n`);
}

function handleSubgoalClear(opts) {
  const goal = resolveGoal(opts);
  if (!goal) return;
  goal.subgoals = [];
  saveGoal(opts.conversationId, opts.workspace, goal);
  process.stdout.write('Subgoals cleared.\n');
}

function handlePreempt(opts) {
  const goal = resolveGoal(opts);
  if (!goal || goal.status !== 'active') return;
  goal.user_preempted = true;
  goal.awaiting_user_after_preempt = true;
  saveGoal(opts.conversationId, opts.workspace, goal);
}

function handleClearPreempt(opts) {
  const goal = resolveGoal(opts);
  if (!goal) return;
  goal.user_preempted = false;
  saveGoal(opts.conversationId, opts.workspace, goal);
}

function handleIncrement(opts) {
  const goal = resolveGoal(opts);
  if (!goal) return;
  incrementTurn(goal);
  saveGoal(opts.conversationId, opts.workspace, goal);
}

const { command, opts } = parseArgs(process.argv.slice(2));

switch (command) {
  case 'set':
    handleSet(opts);
    break;
  case 'status':
    handleStatus(opts);
    break;
  case 'pause':
    handlePause(opts);
    break;
  case 'resume':
    handleResume(opts);
    break;
  case 'clear':
    handleClear(opts);
    break;
  case 'subgoal':
    if (
      opts.text === 'list' ||
      opts.condition === 'list' ||
      (!opts.text && !opts.condition)
    ) {
      handleSubgoalList(opts);
    } else if (opts.text === 'clear' || opts.condition === 'clear') {
      handleSubgoalClear(opts);
    } else if (opts.text === 'remove' || opts.condition === 'remove') {
      handleSubgoalRemove(opts);
    } else {
      handleSubgoalAdd({ ...opts, text: opts.text ?? opts.condition });
    }
    break;
  case 'preempt':
    handlePreempt(opts);
    break;
  case 'clear-preempt':
    handleClearPreempt(opts);
    break;
  case 'increment-turn':
    handleIncrement(opts);
    break;
  default:
    process.stdout.write(`cursor-goal CLI

Commands:
  set --workspace <path> --condition "text" [--conversation-id id]
  status|pause|resume|clear [--conversation-id id] [--workspace path] [--json]
  subgoal --text "criterion" | subgoal list | subgoal clear | subgoal remove --index N
`);
}
