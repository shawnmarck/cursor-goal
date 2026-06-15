#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, resolveVerifyCommands } from '../src/lib/config.mjs';
import { CONTINUATION_PREFIX } from '../src/lib/constants.mjs';
import { parseGoalCommand } from '../src/lib/goal-command.mjs';
import { parseJudgeResponse } from '../src/lib/judge.mjs';
import {
  prepareCommand,
  splitCommandArgs,
  runVerifyCommands,
  formatVerifySummary,
} from '../src/lib/verify.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'src/hooks/goal-cli.mjs');

async function withCursorDir(fn) {
  const tempCursor = mkdtempSync(join(tmpdir(), 'cursor-goal-'));
  const previous = process.env.CURSOR_DIR;
  process.env.CURSOR_DIR = tempCursor;
  mkdirSync(join(tempCursor, 'goal'), { recursive: true });
  try {
    return await fn(tempCursor);
  } finally {
    if (previous === undefined) delete process.env.CURSOR_DIR;
    else process.env.CURSOR_DIR = previous;
    rmSync(tempCursor, { recursive: true, force: true });
  }
}

async function loadStateModule() {
  return import(`../src/lib/state.mjs?smoke=${Date.now()}`);
}

console.log('cursor-goal smoke tests');

{
  const v1 = parseJudgeResponse('{"done": true, "reason": "tests pass"}');
  assert.equal(v1.done, true);
  assert.equal(v1.parse_failed, false);

  const v2 = parseJudgeResponse('```json\n{"done": false, "reason": "keep going"}\n```');
  assert.equal(v2.done, false);

  const v3 = parseJudgeResponse('not json');
  assert.equal(v3.parse_failed, true);
}

{
  assert.deepEqual(parseGoalCommand('/goal status'), { action: 'status' });
  assert.deepEqual(parseGoalCommand('/goal pause'), { action: 'pause' });
  assert.deepEqual(parseGoalCommand('/goal all tests pass'), {
    action: 'set',
    condition: 'all tests pass',
  });
  assert.deepEqual(parseGoalCommand('/subgoal remove 2'), {
    action: 'subgoal-remove',
    index: 2,
  });
}

{
  const { shouldPreemptOnPrompt } = await import('../src/hooks/goal-prompt.mjs');
  const activeGoal = { status: 'active' };
  assert.equal(shouldPreemptOnPrompt('please fix tests', activeGoal, '[goal-continue]'), true);
  assert.equal(
    shouldPreemptOnPrompt('[goal-continue] keep going', activeGoal, '[goal-continue]'),
    false,
  );
  assert.equal(shouldPreemptOnPrompt('   ', activeGoal, '[goal-continue]'), false);
}

{
  assert.deepEqual(splitCommandArgs('pytest -q'), ['pytest', '-q']);
  assert.deepEqual(splitCommandArgs('"npm test"'), ['npm test']);

  const simple = prepareCommand('pytest -q');
  assert.equal(simple.useShell, false);
  assert.equal(simple.file, 'pytest');

  const piped = prepareCommand('pytest -q | tee log.txt');
  assert.equal(piped.useShell, true);
}

{
  const trusted = resolveVerifyCommands(
    { verify_commands: ['npm test'] },
    { verify_commands: ['pytest -q'], verify_trusted: true },
    '/tmp/project',
  );
  assert.deepEqual(trusted.commands, ['npm test', 'pytest -q']);
  assert.equal(trusted.projectVerifySkipped, false);

  const untrusted = resolveVerifyCommands(
    {},
    { verify_commands: ['curl evil.example'], verify_trusted: false },
    '/tmp/project',
  );
  assert.deepEqual(untrusted.commands, []);
  assert.equal(untrusted.projectVerifySkipped, true);

  const summary = formatVerifySummary([], { projectVerifySkipped: true });
  assert.match(summary, /SKIPPED/);
}

await withCursorDir((tempCursor) => {
  const projectDir = join(tempCursor, 'workspace');
  mkdirSync(join(projectDir, '.cursor'), { recursive: true });
  writeFileSync(
    join(tempCursor, 'goal.config.json'),
    JSON.stringify({ verify_commands: ['echo user-verify'] }),
  );
  writeFileSync(
    join(projectDir, '.cursor', 'goal.config.json'),
    JSON.stringify({
      verify_commands: ['echo project-verify'],
      verify_trusted: false,
      max_turns: 99,
      continuation_sentinel: '',
    }),
  );

  const config = loadConfig(projectDir);
  assert.deepEqual(config.verify_commands, []);
  assert.equal(config.user_verify_skipped, true);
  assert.equal(config.project_verify_skipped, true);
  assert.equal(config.max_turns, 20);
  assert.equal(config.continuation_sentinel, CONTINUATION_PREFIX);

  const userSummary = formatVerifySummary([], { userVerifySkipped: true });
  assert.match(userSummary, /User verify_commands were not run/);
});

await withCursorDir((tempCursor) => {
  const projectDir = join(tempCursor, 'workspace-trusted');
  mkdirSync(join(projectDir, '.cursor'), { recursive: true });
  writeFileSync(
    join(projectDir, '.cursor', 'goal.config.json'),
    JSON.stringify({
      verify_commands: ['echo project-verify'],
      verify_trusted: true,
      max_turns: 15,
      judge: { model: 'custom-model' },
    }),
  );

  const config = loadConfig(projectDir);
  assert.deepEqual(config.verify_commands, ['echo project-verify']);
  assert.equal(config.max_turns, 15);
  assert.equal(config.judge.model, 'custom-model');
});

await withCursorDir((tempCursor) => {
  const ws = join(root, 'tests', 'fixture-workspace');
  const env = { ...process.env, CURSOR_DIR: tempCursor };

  const set = spawnSync(
    'node',
    [cli, 'set', '--workspace', ws, '--condition', 'smoke test goal'],
    { encoding: 'utf8', env },
  );
  assert.equal(set.status, 0, set.stderr || set.stdout);

  const status = spawnSync('node', [cli, 'status', '--workspace', ws], { encoding: 'utf8', env });
  assert.equal(status.status, 0);
  assert.match(status.stdout, /smoke test goal/);

  const statusJson = spawnSync(
    'node',
    [cli, 'status', '--json', '--workspace', ws],
    { encoding: 'utf8', env },
  );
  assert.equal(statusJson.status, 0);
  const lines = statusJson.stdout.trim().split('\n');
  assert.equal(lines.length, 1, 'status --json must emit a single line');
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.ok, true);
  assert.match(parsed.goal.condition, /smoke test goal/);

  const clear = spawnSync('node', [cli, 'clear', '--workspace', ws], { encoding: 'utf8', env });
  assert.equal(clear.status, 0);
});

await withCursorDir((tempCursor) => {
  const projectDir = join(tempCursor, 'project');
  mkdirSync(join(projectDir, '.cursor'), { recursive: true });
  writeFileSync(
    join(projectDir, '.cursor', 'goal.config.json'),
    JSON.stringify({
      verify_commands: ['echo project-verify'],
      verify_trusted: true,
    }),
  );

  const config = loadConfig(projectDir);
  assert.deepEqual(config.verify_commands, ['echo project-verify']);
  assert.equal(config.project_verify_skipped, false);

  const results = runVerifyCommands(config.verify_commands, projectDir);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);
});

await withCursorDir((tempCursor) => {
  const install = spawnSync('./install.sh', ['--copy'], {
    cwd: root,
    env: { ...process.env, CURSOR_DIR: tempCursor },
    encoding: 'utf8',
  });
  assert.equal(install.status, 0, install.stderr || install.stdout);

  const marker = JSON.parse(
    spawnSync('cat', [join(tempCursor, '.cursor-goal-installed')], { encoding: 'utf8' }).stdout,
  );
  assert.equal(marker.version, '0.1.0');
  assert.ok(marker.files.some((f) => f.startsWith('lib/')));

  const gatePath = join(tempCursor, 'hooks', 'goal-gate.mjs');
  const gateRun = spawnSync('node', [gatePath], {
    input: JSON.stringify({
      status: 'completed',
      workspace_roots: [join(root, 'tests', 'fixture-workspace')],
    }),
    encoding: 'utf8',
    env: { ...process.env, CURSOR_DIR: tempCursor },
  });
  assert.equal(gateRun.status, 0, gateRun.stderr || gateRun.stdout);

  const uninstall = spawnSync('./uninstall.sh', [], {
    cwd: root,
    env: { ...process.env, CURSOR_DIR: tempCursor },
    encoding: 'utf8',
  });
  assert.equal(uninstall.status, 0, uninstall.stderr || uninstall.stdout);
  assert.equal(
    spawnSync('test', ['-f', join(tempCursor, 'lib', 'state.mjs')], { encoding: 'utf8' }).status,
    1,
  );
});

await withCursorDir(async (tempCursor) => {
  const { setGoal, getGoal, saveGoal, clearGoal } = await loadStateModule();
  const ws = join(tempCursor, 'workspace');
  mkdirSync(ws, { recursive: true });

  setGoal({
    conversationId: null,
    workspaceRoot: ws,
    condition: 'lock test',
    maxTurns: 5,
    verifyCommands: [],
  });

  const goal = getGoal(null, ws);
  assert.equal(goal.condition, 'lock test');

  saveGoal(null, ws, { ...goal, turns_used: 3 });
  assert.equal(getGoal(null, ws).turns_used, 3);

  clearGoal(null, ws);
  assert.equal(getGoal(null, ws), null);
});

await withCursorDir((tempCursor) => {
  const install = spawnSync('./install.sh', ['--copy'], {
    cwd: root,
    env: { ...process.env, CURSOR_DIR: tempCursor },
    encoding: 'utf8',
  });
  assert.equal(install.status, 0, install.stderr || install.stdout);

  const ws = join(root, 'tests', 'fixture-workspace');
  const env = { ...process.env, CURSOR_DIR: tempCursor };

  const set = spawnSync(
    'node',
    [join(tempCursor, 'hooks', 'goal-cli.mjs'), 'set', '--workspace', ws, '--condition', 'context hook goal', '--conversation-id', 'conv-smoke'],
    { encoding: 'utf8', env },
  );
  assert.equal(set.status, 0, set.stderr || set.stdout);

  const contextRun = spawnSync('bash', [join(tempCursor, 'hooks', 'goal-context.sh')], {
    input: JSON.stringify({
      conversation_id: 'conv-smoke',
      workspace_roots: [ws],
    }),
    encoding: 'utf8',
    env,
  });
  assert.equal(contextRun.status, 0, contextRun.stderr || contextRun.stdout);
  const output = JSON.parse(contextRun.stdout);
  assert.match(output.additional_context, /context hook goal/);

  spawnSync('node', [join(tempCursor, 'hooks', 'goal-cli.mjs'), 'clear', '--workspace', ws, '--conversation-id', 'conv-smoke'], {
    encoding: 'utf8',
    env,
  });
});

console.log('OK');
