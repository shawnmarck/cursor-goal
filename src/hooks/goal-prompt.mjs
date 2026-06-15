#!/usr/bin/env node
/**
 * cursor-goal beforeSubmitPrompt hook — parse /goal commands + user preemption.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import { parseGoalCommand } from '../lib/goal-command.mjs';
import { getGoal } from '../lib/state.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, 'goal-cli.mjs');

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

function runCli(args) {
  spawnSync('node', [CLI, ...args], { encoding: 'utf8', stdio: 'pipe' });
}

export function shouldPreemptOnPrompt(prompt, goal, sentinel) {
  return Boolean(
    goal?.status === 'active' &&
      prompt.trim() &&
      !prompt.trimStart().startsWith(sentinel),
  );
}

function main() {
  const input = readInput();
  const prompt = input.prompt ?? '';
  const conversationId = input.conversation_id ?? null;
  const workspaceRoot = input.workspace_roots?.[0] ?? process.cwd();
  const config = loadConfig(workspaceRoot);
  const sentinel = config.continuation_sentinel || '[goal-continue]';

  const parsed = parseGoalCommand(prompt);
  if (parsed) {
    const base = ['--workspace', workspaceRoot];
    if (conversationId) base.push('--conversation-id', conversationId);

    switch (parsed.action) {
      case 'set':
        runCli([...base, 'set', '--condition', parsed.condition]);
        break;
      case 'status':
        runCli([...base, 'status']);
        break;
      case 'pause':
        runCli([...base, 'pause']);
        break;
      case 'resume':
        runCli([...base, 'resume']);
        break;
      case 'clear':
        runCli([...base, 'clear']);
        break;
      case 'subgoal-add':
        runCli([...base, 'subgoal', '--text', parsed.text]);
        break;
      case 'subgoal-list':
        runCli([...base, 'subgoal', 'list']);
        break;
      case 'subgoal-remove':
        runCli([...base, 'subgoal', 'remove', '--index', String(parsed.index)]);
        break;
      case 'subgoal-clear':
        runCli([...base, 'subgoal', 'clear']);
        break;
      default:
        break;
    }
    output({ continue: true });
    return;
  }

  const goal = getGoal(conversationId, workspaceRoot);
  if (shouldPreemptOnPrompt(prompt, goal, sentinel)) {
    const base = ['--workspace', workspaceRoot, 'preempt'];
    if (conversationId) base.push('--conversation-id', conversationId);
    runCli(base);
  }

  output({ continue: true });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main();
