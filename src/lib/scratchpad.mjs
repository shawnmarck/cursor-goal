import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function scratchpadPath(workspaceRoot) {
  return join(workspaceRoot, '.cursor', 'goal', 'scratchpad.md');
}

export function ensureScratchpad(workspaceRoot, condition, subgoals = []) {
  const path = scratchpadPath(workspaceRoot);
  const dir = join(workspaceRoot, '.cursor', 'goal');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  if (!existsSync(path)) {
    writeScratchpad(workspaceRoot, condition, subgoals, 'IN_PROGRESS', []);
  }
  return path;
}

export function readScratchpad(workspaceRoot) {
  const path = scratchpadPath(workspaceRoot);
  if (!existsSync(path)) return '';
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

export function writeScratchpad(
  workspaceRoot,
  condition,
  subgoals,
  status,
  progressLines = [],
) {
  const subgoalLines = subgoals.length
    ? subgoals.map((s) => `- [ ] ${s}`).join('\n')
    : '- (none)';

  const progress = progressLines.length
    ? progressLines.map((line) => `- ${line}`).join('\n')
    : '- Goal initialized.';

  const body = `# Goal

${condition}

## Subgoals

${subgoalLines}

## Progress

${progress}

## Status

${status}
`;

  writeFileSync(scratchpadPath(workspaceRoot), body);
}

export function statusFromScratchpad(text) {
  const match = text.match(/## Status\s*\n\s*(\w+)/i);
  return match?.[1]?.toUpperCase() ?? 'IN_PROGRESS';
}
