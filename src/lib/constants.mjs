import { homedir } from 'node:os';
import { join } from 'node:path';

export function getCursorDir() {
  return process.env.CURSOR_DIR ?? join(homedir(), '.cursor');
}

export function getGoalDir() {
  return join(getCursorDir(), 'goal');
}

export function getStateFile() {
  return join(getGoalDir(), 'state.json');
}

export function getUserConfigPath() {
  return join(getCursorDir(), 'goal.config.json');
}

export const CONTINUATION_PREFIX = '[goal-continue]';
export const DEFAULT_MAX_TURNS = 20;
export const DEFAULT_JUDGE_MODEL = 'gpt-5.5-high-fast';
export const MAX_CONDITION_LENGTH = 4000;
export const MAX_VERIFY_COMMANDS = 20;
export const MAX_CONSECUTIVE_PARSE_FAILURES = 3;
export const JUDGE_TIMEOUT_MS = 120_000;
export const TRANSCRIPT_TAIL_CHARS = 12_000;
