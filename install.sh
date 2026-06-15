#!/usr/bin/env bash
# Install cursor-goal into ~/.cursor (copy mode by default).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CURSOR_DIR="${CURSOR_DIR:-$HOME/.cursor}"
VERSION="$(cat "$REPO_ROOT/VERSION" 2>/dev/null || echo unknown)"
MODE="${1:---copy}"

if [[ "$MODE" != "--copy" && "$MODE" != "--symlink" ]]; then
  echo "Usage: $0 [--copy|--symlink]" >&2
  echo "  --copy     copy files into ~/.cursor (recommended for end users)" >&2
  echo "  --symlink  symlink from this repo (development only)" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: node is required but was not found in PATH." >&2
  echo "Install Node.js 18+ and retry." >&2
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "Error: jq is required but was not found in PATH." >&2
  echo "Install jq (e.g. apt install jq, brew install jq) and retry." >&2
  exit 1
fi

echo "cursor-goal install (v$VERSION)"
echo "  repo:   $REPO_ROOT"
echo "  target: $CURSOR_DIR"
echo "  mode:   $MODE"
if [[ "$MODE" == "--symlink" ]]; then
  echo "  note:   symlink mode is for development; use --copy for stable installs"
fi

mkdir -p "$CURSOR_DIR/skills" "$CURSOR_DIR/hooks" "$CURSOR_DIR/goal" "$CURSOR_DIR/lib"

INSTALLED_FILES=()

link_or_copy() {
  local src="$1"
  local dest="$2"
  if [[ "$MODE" == "--copy" ]]; then
    rm -f "$dest"
    cp -a "$src" "$dest"
  else
    ln -sfn "$src" "$dest"
  fi
}

link_or_copy "$REPO_ROOT/src/skills/goal" "$CURSOR_DIR/skills/goal"
link_or_copy "$REPO_ROOT/src/hooks/goal-gate.mjs" "$CURSOR_DIR/hooks/goal-gate.mjs"
link_or_copy "$REPO_ROOT/src/hooks/goal-cli.mjs" "$CURSOR_DIR/hooks/goal-cli.mjs"
link_or_copy "$REPO_ROOT/src/hooks/goal-prompt.mjs" "$CURSOR_DIR/hooks/goal-prompt.mjs"
link_or_copy "$REPO_ROOT/src/hooks/goal-context.sh" "$CURSOR_DIR/hooks/goal-context.sh"

for lib_file in "$REPO_ROOT/src/lib/"*.mjs; do
  dest="$CURSOR_DIR/lib/$(basename "$lib_file")"
  link_or_copy "$lib_file" "$dest"
  INSTALLED_FILES+=("lib/$(basename "$lib_file")")
done

chmod +x "$CURSOR_DIR/hooks/goal-gate.mjs" \
  "$CURSOR_DIR/hooks/goal-cli.mjs" \
  "$CURSOR_DIR/hooks/goal-prompt.mjs" \
  "$CURSOR_DIR/hooks/goal-context.sh"

if [[ ! -f "$CURSOR_DIR/goal.config.json" ]]; then
  cp "$REPO_ROOT/src/config/goal.config.json" "$CURSOR_DIR/goal.config.json"
  echo "  installed default $CURSOR_DIR/goal.config.json"
else
  echo "  kept existing $CURSOR_DIR/goal.config.json"
fi

HOOKS_JSON="$CURSOR_DIR/hooks.json"
FRAGMENT="$REPO_ROOT/templates/hooks.fragment.json"
MARKER_FILE="$CURSOR_DIR/.cursor-goal-installed"

merge_hooks_json() {
  jq -s '
    .[0] as $base | .[1] as $frag |
    $base * {
      version: 1,
      hooks: (
        ($base.hooks // {}) as $h |
        ($frag.hooks // {}) as $f |
        $h + $f | to_entries | map(
          .key as $k |
          .value as $existing |
          ($f[$k] // []) as $incoming |
          .value = (
            if ($existing | length) == 0 then $incoming
            else
              ($existing | map(select(
                (.command // "") | test("goal-gate|goal-prompt|goal-context") | not
              ))) + $incoming
            end
          )
        ) | from_entries
      )
    }
  ' "$1" "$2"
}

if [[ ! -f "$HOOKS_JSON" ]]; then
  cp "$FRAGMENT" "$HOOKS_JSON"
  echo "  created $HOOKS_JSON"
else
  backup="$HOOKS_JSON.bak.$(date +%Y%m%d%H%M%S)"
  cp "$HOOKS_JSON" "$backup"
  merge_hooks_json "$HOOKS_JSON" "$FRAGMENT" > "$HOOKS_JSON.tmp"
  mv "$HOOKS_JSON.tmp" "$HOOKS_JSON"
  echo "  merged cursor-goal hooks into $HOOKS_JSON (backup: $backup)"
fi

files_json=$(printf '%s\n' "${INSTALLED_FILES[@]}" | jq -R . | jq -s .)
jq -n \
  --arg version "$VERSION" \
  --arg installed_at "$(date -Iseconds)" \
  --arg mode "$MODE" \
  --argjson files "$files_json" \
  '{version: $version, installed_at: $installed_at, mode: $mode, files: $files}' \
  > "$MARKER_FILE"

echo ""
echo "Installed. Restart Cursor or reload hooks if they do not pick up immediately."
echo ""
echo "Try in Agent chat:"
echo "  /goal status"
echo "  /goal run echo hello in the terminal to prove the loop works"
echo ""
echo "Project verify commands: add .cursor/goal.config.json with verify_trusted: true."
