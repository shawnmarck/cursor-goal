export function parseGoalCommand(prompt) {
  const trimmed = prompt.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower === '/goal' ||
    lower === 'goal' ||
    lower === '/goal status' ||
    lower === 'goal status'
  ) {
    return { action: 'status' };
  }
  if (/^\/?goal\s+(pause|resume|clear|stop|cancel)$/i.test(trimmed)) {
    const cmd = trimmed.split(/\s+/).pop().toLowerCase();
    if (cmd === 'stop' || cmd === 'cancel') return { action: 'clear' };
    return { action: cmd };
  }
  if (/^\/?goal\s+/i.test(trimmed)) {
    const condition = trimmed.replace(/^\/?goal\s+/i, '').trim();
    if (
      ['pause', 'resume', 'clear', 'status', 'stop', 'cancel'].includes(
        condition.toLowerCase(),
      )
    ) {
      return parseGoalCommand(`/goal ${condition}`);
    }
    return { action: 'set', condition };
  }
  if (/^\/?subgoal\s*$/i.test(trimmed)) return { action: 'subgoal-list' };
  if (/^\/?subgoal\s+clear$/i.test(trimmed)) return { action: 'subgoal-clear' };
  if (/^\/?subgoal\s+remove\s+(\d+)$/i.test(trimmed)) {
    const m = trimmed.match(/remove\s+(\d+)/i);
    return { action: 'subgoal-remove', index: Number(m[1]) };
  }
  if (/^\/?subgoal\s+/i.test(trimmed)) {
    const text = trimmed.replace(/^\/?subgoal\s+/i, '').trim();
    return { action: 'subgoal-add', text };
  }
  return null;
}
