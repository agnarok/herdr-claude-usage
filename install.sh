#!/bin/sh
set -eu

usage() {
  cat <<EOF
Usage: ./install.sh [--layout NAME] [--statusline]

Installs the Claude usage pane into Herdr's left sidebar, under Agents.

  --layout NAME   add the pane to this layout (default: the one on screen).
                  A layout Herdr ships is cloned first as NAME-usage, because
                  Herdr rewrites its own layouts on every start.
  --statusline    when Claude Code has no status line yet, set it to the
                  recorder that feeds this pane. An existing status line is
                  never changed: the script prints the line to add to it.
EOF
}

repo=$(cd "$(dirname "$0")" && pwd)
home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
claude_settings="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
layout_name=""
set_statusline=false

while [ $# -gt 0 ]; do
  case $1 in
    --layout) layout_name=${2:?--layout needs a name}; shift 2 ;;
    --statusline) set_statusline=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
  esac
done

require() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing $1. $2" >&2; exit 1; }
}
require herdr-app "Install the Herdr desktop app first."
require jq "Install it with: brew install jq"

status=$(herdr-app status 2>/dev/null) || { echo "Open the Herdr window, then run this again." >&2; exit 1; }

name=claude-usage
staging="$home/.install-$name.$$"
rm -rf "$staging"
mkdir -p "$staging" "$home/mods"
cp -R "$repo/mods/$name/." "$staging/"
chmod +x "$staging/record.sh"
if [ -e "$home/mods/$name" ]; then
  backup="$home/.backup-$name.$(date +%s).$$"
  mv "$home/mods/$name" "$backup"
  echo "Kept the previous $name in $backup"
fi
mv "$staging" "$home/mods/$name"
echo "Installed mods/$name"

target=${layout_name:-$(printf '%s' "$status" | jq -r '.layout')}
file="$home/layouts/$target.json"
[ -f "$file" ] || { echo "No layout at $file" >&2; exit 1; }

if ! jq -e '.cloned_from' "$file" >/dev/null; then
  clone="$target-usage"
  if [ ! -f "$home/layouts/$clone.json" ]; then
    herdr-app do layout.clone "$(jq -cn --arg name "$target" --arg as "$clone" '{name: $name, as: $as}')" >/dev/null
    echo "Cloned layout $target as $clone"
  fi
  target=$clone
  file="$home/layouts/$target.json"
fi

patched="$file.install.$$"
jq '
  def pane: {id: "usage", type: "block", size: {px: 152}, content: {mod: "claude-usage"}};
  def patch:
    if type == "object" then
      (if ((.children // []) | map(.id) | index("agents")) != null and ((.children // []) | map(.id) | index("usage")) == null
       then .children |= (index(map(select(.id == "agents"))[0]) as $at | .[:$at + 1] + [pane] + .[$at + 1:])
       else . end)
      | (if .children then .children |= map(patch) else . end)
    else . end;
  patch
' "$file" > "$patched"

if ! jq -e '[.. | objects | select(.id? == "usage" and .content.mod? == "claude-usage")] | length > 0' "$patched" >/dev/null; then
  rm -f "$patched"
  echo "Layout $target has no \"agents\" block, so the pane was not added." >&2
  echo "The mod is installed; add the block by hand as the README shows." >&2
  exit 1
fi

if cmp -s "$file" "$patched"; then
  rm -f "$patched"
  echo "Layout $target already has the pane"
else
  mv "$patched" "$file"
  echo "Added the pane to layout $target"
fi

herdr-app do layout.switch "$(jq -cn --arg name "$target" '{name: $name}')" >/dev/null

recorder="$home/mods/$name/record.sh"
existing=$(jq -r '.statusLine.command // empty' "$claude_settings" 2>/dev/null || true)
if [ -n "$existing" ] && printf '%s' "$existing" | grep -q "claude-usage/record.sh"; then
  echo "Claude Code's status line already feeds the pane."
elif [ -z "$existing" ] && $set_statusline; then
  mkdir -p "$(dirname "$claude_settings")"
  [ -f "$claude_settings" ] && cp "$claude_settings" "$claude_settings.backup.$(date +%s)"
  current=$(cat "$claude_settings" 2>/dev/null || echo '{}')
  printf '%s' "$current" | jq --arg command "sh $recorder" '.statusLine = {type: "command", command: $command}' > "$claude_settings.$$"
  mv "$claude_settings.$$" "$claude_settings"
  echo "Set Claude Code's status line to the recorder."
elif [ -z "$existing" ]; then
  echo
  echo "Last step: Claude Code has no status line. Run again with --statusline,"
  echo "or add this to $claude_settings:"
  echo "  \"statusLine\": { \"type\": \"command\", \"command\": \"sh $recorder\" }"
else
  echo
  echo "Last step: your status line script ($existing) reads Claude Code's JSON from stdin."
  echo "Right after it reads it, pass a copy to the recorder, for example:"
  echo "  input=\$(cat)"
  echo "  printf '%s' \"\$input\" | sh $recorder"
fi
echo "The pane fills in after Claude Code's next reply."
