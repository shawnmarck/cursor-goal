import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { getGoalDir, getStateFile } from './constants.mjs';

function stateFile() {
  return getStateFile();
}

function lockFile() {
  return `${stateFile()}.lock`;
}
const LOCK_STALE_MS = 30_000;
const LOCK_RETRIES = 100;
const LOCK_RETRY_MS = 25;

function ensureDir() {
  const goalDir = getGoalDir();
  if (!existsSync(goalDir)) mkdirSync(goalDir, { recursive: true });
}

function sleepMs(ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // busy-wait for short lock retries
  }
}

function acquireLock() {
  ensureDir();

  for (let attempt = 0; attempt < LOCK_RETRIES; attempt += 1) {
    try {
      const fd = openSync(lockFile(), 'wx');
      closeSync(fd);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;

      try {
        const { mtimeMs } = statSync(lockFile());
        if (Date.now() - mtimeMs > LOCK_STALE_MS) {
          unlinkSync(lockFile());
          continue;
        }
      } catch {
        // lock file disappeared or is unreadable; retry
      }

      sleepMs(LOCK_RETRY_MS);
    }
  }

  throw new Error('Failed to acquire goal state lock');
}

function releaseLock() {
  try {
    unlinkSync(lockFile());
  } catch {
    // ignore missing lock
  }
}

function withLock(fn) {
  acquireLock();
  try {
    return fn();
  } finally {
    releaseLock();
  }
}

function loadStoreUnlocked() {
  ensureDir();
  const file = stateFile();
  if (!existsSync(file)) {
    return { by_conversation: {}, by_workspace: {} };
  }
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return {
      by_conversation: data.by_conversation ?? {},
      by_workspace: data.by_workspace ?? {},
    };
  } catch {
    return { by_conversation: {}, by_workspace: {} };
  }
}

function saveStoreUnlocked(store) {
  ensureDir();
  const file = stateFile();
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2));
  renameSync(tmp, file);
}

function nowIso() {
  return new Date().toISOString();
}

function baseGoal(condition, workspaceRoot, maxTurns, verifyCommands) {
  return {
    condition: condition.trim(),
    status: 'active',
    turns_used: 0,
    max_turns: maxTurns,
    subgoals: [],
    verify_commands: verifyCommands ?? [],
    workspace_root: workspaceRoot,
    set_at: nowIso(),
    updated_at: nowIso(),
    last_verdict: null,
    last_reason: null,
    consecutive_parse_failures: 0,
    user_preempted: false,
    awaiting_user_after_preempt: false,
  };
}

export function bindWorkspaceGoal(conversationId, workspaceRoot) {
  return withLock(() => {
    const store = loadStoreUnlocked();
    const ws = store.by_workspace[workspaceRoot];
    if (!ws || ws.status === 'cleared') return null;
    store.by_conversation[conversationId] = {
      ...ws,
      conversation_id: conversationId,
    };
    delete store.by_workspace[workspaceRoot];
    saveStoreUnlocked(store);
    return store.by_conversation[conversationId];
  });
}

export function getGoal(conversationId, workspaceRoot) {
  return withLock(() => {
    const store = loadStoreUnlocked();
    if (conversationId && store.by_conversation[conversationId]) {
      return store.by_conversation[conversationId];
    }
    if (workspaceRoot && store.by_workspace[workspaceRoot]) {
      return store.by_workspace[workspaceRoot];
    }
    return null;
  });
}

export function saveGoal(conversationId, workspaceRoot, goal) {
  return withLock(() => {
    const store = loadStoreUnlocked();
    goal.updated_at = nowIso();
    if (conversationId) {
      goal.conversation_id = conversationId;
      store.by_conversation[conversationId] = goal;
      if (workspaceRoot) delete store.by_workspace[workspaceRoot];
    } else if (workspaceRoot) {
      store.by_workspace[workspaceRoot] = goal;
    }
    saveStoreUnlocked(store);
    return goal;
  });
}

export function setGoal({
  conversationId,
  workspaceRoot,
  condition,
  maxTurns,
  verifyCommands,
}) {
  const goal = baseGoal(condition, workspaceRoot, maxTurns, verifyCommands);
  return saveGoal(conversationId, workspaceRoot, goal);
}

export function clearGoal(conversationId, workspaceRoot) {
  withLock(() => {
    const store = loadStoreUnlocked();
    if (conversationId) delete store.by_conversation[conversationId];
    if (workspaceRoot) delete store.by_workspace[workspaceRoot];
    saveStoreUnlocked(store);
  });
}

export function pauseGoal(goal, reason) {
  goal.status = 'paused';
  goal.last_reason = reason;
  goal.updated_at = nowIso();
  return goal;
}

export function resumeGoal(goal) {
  goal.status = 'active';
  goal.turns_used = 0;
  goal.consecutive_parse_failures = 0;
  goal.user_preempted = false;
  goal.awaiting_user_after_preempt = false;
  goal.updated_at = nowIso();
  return goal;
}

export function markDone(goal, reason) {
  goal.status = 'done';
  goal.last_verdict = 'done';
  goal.last_reason = reason;
  goal.updated_at = nowIso();
  return goal;
}

export function incrementTurn(goal) {
  goal.turns_used += 1;
  goal.updated_at = nowIso();
  return goal;
}

export function listGoals() {
  return withLock(() => loadStoreUnlocked());
}
