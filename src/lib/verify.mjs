import { spawnSync } from 'node:child_process';
import { MAX_VERIFY_COMMANDS } from './constants.mjs';

const SHELL_METACHAR_RE = /[|&;<>$`\\]|^\s*\w+=/;

export function splitCommandArgs(command) {
  const args = [];
  let current = '';
  let inQuote = null;

  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    if (inQuote) {
      if (char === inQuote) inQuote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      inQuote = char;
    } else if (char === ' ' || char === '\t') {
      if (current) {
        args.push(current);
        current = '';
      }
    } else {
      current += char;
    }
  }

  if (current) args.push(current);
  return args;
}

export function prepareCommand(command) {
  const trimmed = String(command ?? '').trim();
  if (!trimmed || SHELL_METACHAR_RE.test(trimmed)) {
    return { useShell: true, command: trimmed };
  }

  const parts = splitCommandArgs(trimmed);
  if (!parts.length) return { useShell: true, command: trimmed };

  const [file, ...args] = parts;
  return { useShell: false, file, args };
}

export function runVerifyCommands(commands, workspaceRoot) {
  if (!commands?.length) return [];

  const limited = commands.slice(0, MAX_VERIFY_COMMANDS);
  return limited.map((command) => runOne(command, workspaceRoot));
}

function runOne(command, workspaceRoot) {
  const started = Date.now();
  const prepared = prepareCommand(command);
  const spawnOptions = {
    cwd: workspaceRoot || process.cwd(),
    encoding: 'utf8',
    timeout: 600_000,
    maxBuffer: 2 * 1024 * 1024,
  };

  const result = prepared.useShell
    ? spawnSync(prepared.command, { ...spawnOptions, shell: true })
    : spawnSync(prepared.file, prepared.args, { ...spawnOptions, shell: false });

  const stdout = (result.stdout || '').slice(-4000);
  const stderr = (result.stderr || '').slice(-2000);
  const exitCode = result.status ?? 1;
  return {
    command,
    exitCode,
    ok: exitCode === 0,
    stdout,
    stderr,
    duration_ms: Date.now() - started,
    error: result.error?.message ?? null,
    shell: prepared.useShell,
  };
}

export function allVerifyPassed(results) {
  if (!results.length) return true;
  return results.every((r) => r.ok);
}

export function formatVerifySummary(
  results,
  { projectVerifySkipped = false, userVerifySkipped = false } = {},
) {
  const lines = [];

  if (userVerifySkipped) {
    lines.push(
      'SKIPPED: User verify_commands were not run in this workspace. Set "verify_trusted": true in .cursor/goal.config.json after review, add the workspace to trusted_workspaces in ~/.cursor/goal.config.json, or set "verify_user_in_untrusted_workspaces": true.',
    );
  }

  if (projectVerifySkipped) {
    lines.push(
      'SKIPPED: Project verify_commands were not run. Set "verify_trusted": true in .cursor/goal.config.json after reviewing them.',
    );
  }

  if (!results.length) {
    lines.push('No verify commands configured.');
    return lines.join('\n\n');
  }

  lines.push(
    results
      .map((r) => {
        const status = r.ok ? 'PASS' : 'FAIL';
        const shellNote = r.shell ? '' : ' (no shell)';
        const detail = r.ok
          ? ''
          : `\nstdout: ${r.stdout}\nstderr: ${r.stderr}`;
        return `${status} (${r.exitCode})${shellNote}: ${r.command}${detail}`;
      })
      .join('\n\n'),
  );

  return lines.join('\n\n');
}
