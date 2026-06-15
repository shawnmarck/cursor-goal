import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONTINUATION_PREFIX,
  DEFAULT_JUDGE_MODEL,
  DEFAULT_MAX_TURNS,
  MAX_VERIFY_COMMANDS,
  getUserConfigPath,
} from './constants.mjs';

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function asCommandList(value) {
  return Array.isArray(value)
    ? value.filter((entry) => typeof entry === 'string' && entry.trim())
    : [];
}

function normalizeSentinel(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function resolveSentinel(user, project, projectTrusted) {
  const candidates = [
    projectTrusted ? normalizeSentinel(project?.continuation_sentinel) : null,
    normalizeSentinel(user?.continuation_sentinel),
  ];
  for (const sentinel of candidates) {
    if (sentinel) return sentinel;
  }
  return CONTINUATION_PREFIX;
}

function isWorkspaceInAllowlist(user, workspaceRoot) {
  const allowlist = Array.isArray(user?.trusted_workspaces)
    ? user.trusted_workspaces
    : [];
  if (!workspaceRoot || !allowlist.length) return false;

  const normalized = workspaceRoot.replace(/\/+$/, '');
  return allowlist.some((entry) => {
    if (typeof entry !== 'string' || !entry.trim()) return false;
    const allowed = entry.trim().replace(/\/+$/, '');
    return normalized === allowed || normalized.startsWith(`${allowed}/`);
  });
}

export function isWorkspaceTrustedForUserCommands(
  user,
  workspaceRoot,
  project,
  projectConfigExists,
) {
  if (user?.verify_user_in_untrusted_workspaces === true) return true;
  if (isWorkspaceInAllowlist(user, workspaceRoot)) return true;
  if (!projectConfigExists) return true;
  if (project?.verify_trusted === true) return true;
  return false;
}

export function resolveVerifyCommands(user, project, workspaceRoot) {
  const userCommands = asCommandList(user?.verify_commands);
  const projectCommands = asCommandList(project?.verify_commands);
  const projectConfigPath = workspaceRoot
    ? join(workspaceRoot, '.cursor', 'goal.config.json')
    : null;
  const projectConfigExists = Boolean(
    projectConfigPath && existsSync(projectConfigPath),
  );

  let commands = [];
  let userVerifySkipped = false;
  let projectVerifySkipped = false;

  if (
    isWorkspaceTrustedForUserCommands(
      user,
      workspaceRoot,
      project,
      projectConfigExists,
    )
  ) {
    commands = [...userCommands];
  } else if (userCommands.length > 0) {
    userVerifySkipped = true;
  }

  if (projectCommands.length > 0) {
    if (project?.verify_trusted === true) {
      commands = [...commands, ...projectCommands];
    } else {
      projectVerifySkipped = true;
    }
  }

  if (commands.length > MAX_VERIFY_COMMANDS) {
    commands = commands.slice(0, MAX_VERIFY_COMMANDS);
  }

  return { commands, projectVerifySkipped, userVerifySkipped };
}

function projectValue(project, projectTrusted, key) {
  if (!projectTrusted || project?.[key] === undefined) return undefined;
  return project[key];
}

export function loadConfig(workspaceRoot) {
  const user = readJson(getUserConfigPath()) ?? {};
  const projectConfigPath = workspaceRoot
    ? join(workspaceRoot, '.cursor', 'goal.config.json')
    : null;
  const project = projectConfigPath ? readJson(projectConfigPath) : null;
  const projectTrusted = project?.verify_trusted === true;

  const { commands: verify_commands, projectVerifySkipped, userVerifySkipped } =
    resolveVerifyCommands(user, project, workspaceRoot);

  const projectMaxTurns = projectValue(project, projectTrusted, 'max_turns');
  const projectFailOpen = projectValue(project, projectTrusted, 'fail_open');
  const projectParseFailures = projectValue(
    project,
    projectTrusted,
    'max_consecutive_parse_failures',
  );

  const projectJudge = projectTrusted ? project?.judge : null;

  return {
    max_turns: projectMaxTurns ?? user.max_turns ?? DEFAULT_MAX_TURNS,
    judge: {
      model:
        projectJudge?.model ?? user.judge?.model ?? DEFAULT_JUDGE_MODEL,
      timeout_seconds:
        projectJudge?.timeout_seconds ??
        user.judge?.timeout_seconds ??
        120,
    },
    verify_commands,
    project_verify_skipped: projectVerifySkipped,
    user_verify_skipped: userVerifySkipped,
    continuation_sentinel: resolveSentinel(user, project, projectTrusted),
    fail_open: projectFailOpen ?? user.fail_open ?? true,
    max_consecutive_parse_failures:
      projectParseFailures ??
      user.max_consecutive_parse_failures ??
      3,
  };
}
