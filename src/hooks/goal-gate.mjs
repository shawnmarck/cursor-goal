#!/usr/bin/env node
/**
 * cursor-goal stop hook — verify gate + LLM judge + auto-continue.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import { CONTINUATION_PREFIX } from '../lib/constants.mjs';
import { runJudge } from '../lib/judge.mjs';
import { readScratchpad } from '../lib/scratchpad.mjs';
import {
  bindWorkspaceGoal,
  getGoal,
  incrementTurn,
  markDone,
  pauseGoal,
  saveGoal,
} from '../lib/state.mjs';
import { readTranscriptTail } from '../lib/transcript.mjs';
import {
  allVerifyPassed,
  formatVerifySummary,
  runVerifyCommands,
} from '../lib/verify.mjs';

function readInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

function output(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function buildContinuation(goal, reason, sentinel) {
  const subgoals = goal.subgoals?.length
    ? goal.subgoals.map((s, i) => `${i + 1}. ${s}`).join('\n')
    : '(none)';

  return `${sentinel} Continue working toward the active goal.

Goal: ${goal.condition}

Subgoals:
${subgoals}

Judge feedback: ${reason}

Turn: ${goal.turns_used}/${goal.max_turns}

Update .cursor/goal/scratchpad.md with concrete progress. Run verify commands when appropriate. Do not ask the user whether to continue.`;
}

function main() {
  const input = readInput();
  const conversationId = input.conversation_id ?? null;
  const workspaceRoot = input.workspace_roots?.[0] ?? process.cwd();
  const status = input.status ?? 'completed';

  if (status === 'aborted' || status === 'error') {
    const goal = getGoal(conversationId, workspaceRoot);
    if (goal?.status === 'active') {
      pauseGoal(goal, `Agent stopped: ${status}`);
      saveGoal(conversationId, workspaceRoot, goal);
    }
    output({});
    return;
  }

  let goal = getGoal(conversationId, workspaceRoot);
  if (!goal && conversationId) {
    goal = bindWorkspaceGoal(conversationId, workspaceRoot);
  }

  if (!goal || goal.status !== 'active') {
    output({});
    return;
  }

  const config = loadConfig(workspaceRoot);
  const sentinel = config.continuation_sentinel || CONTINUATION_PREFIX;

  if (goal.user_preempted) {
    goal.user_preempted = false;
    goal.awaiting_user_after_preempt = false;
    saveGoal(conversationId, workspaceRoot, goal);
    output({});
    return;
  }

  incrementTurn(goal);
  saveGoal(conversationId, workspaceRoot, goal);

  const verifyResults = runVerifyCommands(
    config.verify_commands,
    goal.workspace_root || workspaceRoot,
  );
  const verifySummary = formatVerifySummary(verifyResults, {
    projectVerifySkipped: config.project_verify_skipped,
    userVerifySkipped: config.user_verify_skipped,
  });
  const verifyOk = allVerifyPassed(verifyResults);

  const { lastAssistant } = readTranscriptTail(input.transcript_path);
  const scratchpad = readScratchpad(goal.workspace_root || workspaceRoot);

  const verdict = runJudge({
    model: config.judge.model,
    condition: goal.condition,
    subgoals: goal.subgoals ?? [],
    verifySummary,
    lastAssistant,
    scratchpad,
    timeoutMs: (config.judge.timeout_seconds ?? 120) * 1000,
  });

  if (verdict.parse_failed) {
    goal.consecutive_parse_failures = (goal.consecutive_parse_failures ?? 0) + 1;
  } else if (!verdict.transport_error) {
    goal.consecutive_parse_failures = 0;
  }

  goal.last_verdict = verdict.done ? 'done' : 'continue';
  goal.last_reason = verdict.reason;

  if (verdict.done) {
    markDone(goal, verdict.reason);
    saveGoal(conversationId, workspaceRoot, goal);
    process.stderr.write(`✓ Goal achieved: ${verdict.reason}\n`);
    output({});
    return;
  }

  if (
    !config.fail_open &&
    (verdict.transport_error || verdict.parse_failed)
  ) {
    pauseGoal(goal, `Judge error: ${verdict.reason}`);
    saveGoal(conversationId, workspaceRoot, goal);
    process.stderr.write(
      `⏸ Goal paused — judge error (fail_open=false): ${verdict.reason}\n`,
    );
    output({});
    return;
  }

  if (
    goal.consecutive_parse_failures >=
    (config.max_consecutive_parse_failures ?? 3)
  ) {
    pauseGoal(goal, 'Too many judge parse failures');
    saveGoal(conversationId, workspaceRoot, goal);
    process.stderr.write(
      `⏸ Goal paused — judge parse failures. Check judge model (${config.judge.model}).\n`,
    );
    output({});
    return;
  }

  if (goal.turns_used >= goal.max_turns) {
    pauseGoal(goal, `Turn budget exhausted (${goal.max_turns})`);
    saveGoal(conversationId, workspaceRoot, goal);
    process.stderr.write(
      `⏸ Goal paused — ${goal.max_turns}/${goal.max_turns} turns. Use /goal resume.\n`,
    );
    output({});
    return;
  }

  saveGoal(conversationId, workspaceRoot, goal);
  const reason = verifyOk
    ? verdict.reason
    : `${verdict.reason}\n\nVerify failures:\n${verifySummary}`;

  process.stderr.write(
    `↻ Continuing toward goal (${goal.turns_used}/${goal.max_turns}): ${verdict.reason}\n`,
  );

  output({
    followup_message: buildContinuation(goal, reason, sentinel),
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main();
