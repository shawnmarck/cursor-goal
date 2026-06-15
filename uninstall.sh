#!/usr/bin/env bash
set -euo pipefail

CURSOR_DIR="${CURSOR_DIR:-$HOME/.cursor}"
MARKER_FILE="$CURSOR_DIR/.cursor-goal-installed"

echo "cursor-goal uninstall"

rm -rf "$CURSOR_DIR/skills/goal"
rm -f "$CURSOR_DIR/hooks/goal-gate.mjs"
rm -f "$CURSOR_DIR/hooks/goal-cli.mjs"
rm -f "$CURSOR_DIR/hooks/goal-prompt.mjs"
rm -f "$CURSOR_DIR/hooks/goal-context.sh"

if [[ -f "$MARKER_FILE" ]] && command -v jq >/dev/null 2>&1; then
  while IFS= read -r rel_path; do
    [[ -z "$rel_path" ]] && continue
    rm -f "$CURSOR_DIR/$rel_path"
  done < <(jq -r '.files[]? // empty' "$MARKER_FILE")
else
  for lib_file in "$CURSOR_DIR/lib/"*.mjs; do
    [[ -e "$lib_file" ]] || continue
    case "$(basename "$lib_file")" in
      config.mjs|constants.mjs|goal-command.mjs|judge.mjs|scratchpad.mjs|state.mjs|transcript.mjs|verify.mjs)
        rm -f "$lib_file"
        ;;
    esac
  done
fi

rm -f "$MARKER_FILE"

if [[ -f "$CURSOR_DIR/hooks.json" ]]; then
  jq '
    .hooks |= with_entries(
      .value |= map(select((.command // "") | test("goal-gate|goal-prompt|goal-context") | not))
    )
  ' "$CURSOR_DIR/hooks.json" > "$CURSOR_DIR/hooks.json.tmp"
  mv "$CURSOR_DIR/hooks.json.tmp" "$CURSOR_DIR/hooks.json"
  echo "  removed cursor-goal entries from hooks.json"
fi

echo "Done. goal.config.json and ~/.cursor/goal/state.json were kept."
