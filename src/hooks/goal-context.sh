#!/usr/bin/env bash
# cursor-goal sessionStart hook — inject active goal context.
set -euo pipefail

input=$(cat)
conversation_id=$(echo "$input" | jq -r '.conversation_id // empty')
workspace_root=$(echo "$input" | jq -r '.workspace_roots[0] // empty')

if [[ -z "$conversation_id" || -z "$workspace_root" ]]; then
  echo '{}'
  exit 0
fi

CURSOR_DIR="${CURSOR_DIR:-$HOME/.cursor}"

status_json=$(node "$CURSOR_DIR/hooks/goal-cli.mjs" status \
  --json \
  --conversation-id "$conversation_id" \
  --workspace "$workspace_root" 2>/dev/null)

goal_condition=$(echo "$status_json" | jq -r '.goal.condition // empty')
goal_status=$(echo "$status_json" | jq -r '.goal.status // empty')
turns_used=$(echo "$status_json" | jq -r '.goal.turns_used // 0')
max_turns=$(echo "$status_json" | jq -r '.goal.max_turns // 20')

if [[ -z "$goal_condition" || "$goal_status" == "null" || "$goal_status" == "cleared" || "$goal_status" == "done" ]]; then
  echo '{}'
  exit 0
fi

jq -n \
  --arg ctx "Active cursor-goal ($goal_status, ${turns_used}/${max_turns}): $goal_condition. Update .cursor/goal/scratchpad.md each turn." \
  '{ "additional_context": $ctx }'
