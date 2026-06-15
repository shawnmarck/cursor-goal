import { spawnSync } from 'node:child_process';
import { JUDGE_TIMEOUT_MS } from './constants.mjs';

const JUDGE_SYSTEM = `You are a goal completion judge for a coding agent.
Respond with ONLY one JSON object on a single line: {"done": boolean, "reason": "short explanation"}

Mark done=true when:
1. The assistant explicitly confirms completion WITH evidence in the transcript, OR
2. All verify commands passed AND every subgoal is satisfied, OR
3. The goal is blocked, impossible, or requires human input (stop burning turns).

Otherwise done=false (CONTINUE). Prefer false negatives over false positives.`;

export function parseJudgeResponse(text) {
  if (!text?.trim()) {
    return { done: false, reason: 'Empty judge response', parse_failed: true };
  }
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const jsonMatch = candidate.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return {
      done: false,
      reason: 'Judge returned non-JSON',
      parse_failed: true,
    };
  }
  try {
    const parsed = JSON.parse(jsonMatch[0]);
    const done = normalizeDone(parsed.done);
    return {
      done,
      reason: String(parsed.reason ?? '').trim() || (done ? 'Done' : 'Continue'),
      parse_failed: false,
    };
  } catch {
    return {
      done: false,
      reason: 'Malformed judge JSON',
      parse_failed: true,
    };
  }
}

function normalizeDone(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', 'yes', 'done', '1'].includes(v)) return true;
    if (['false', 'no', 'not yet', '0'].includes(v)) return false;
  }
  return false;
}

export function runJudge({
  model,
  condition,
  subgoals,
  verifySummary,
  lastAssistant,
  scratchpad,
  timeoutMs = JUDGE_TIMEOUT_MS,
}) {
  const subgoalBlock = subgoals?.length
    ? subgoals.map((s, i) => `${i + 1}. ${s}`).join('\n')
    : '(none)';

  const userPrompt = `${JUDGE_SYSTEM}

Goal condition:
${condition}

Subgoals:
${subgoalBlock}

Verify command results:
${verifySummary}

Scratchpad status excerpt:
${scratchpad?.slice(-3000) || '(empty)'}

Last assistant response (truncated):
${lastAssistant || '(empty)'}

Return JSON only.`;

  const result = spawnSync(
    'agent',
    ['-p', '--mode', 'ask', '--trust', '--model', model, '--output-format', 'text', userPrompt],
    {
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
    },
  );

  if (result.error) {
    return {
      done: false,
      reason: `Judge error: ${result.error.message}`,
      parse_failed: false,
      transport_error: true,
    };
  }

  const output = (result.stdout || result.stderr || '').trim();
  const verdict = parseJudgeResponse(output);
  return { ...verdict, raw: output.slice(0, 500) };
}
