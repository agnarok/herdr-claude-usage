#!/bin/sh
input=$(cat)
file="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/claude-usage.json"
previous=$(jq -ce 'objects' "$file" 2>/dev/null || echo '{}')
if usage=$(printf '%s' "$input" | jq -ce --argjson previous "$previous" '
  select(.rate_limits) | .rate_limits as $reported | ($previous.rate_limits // {}) as $known
  | reduce (($reported + $known) | keys[]) as $window ({};
      .[$window] = ([$reported[$window], $known[$window]] | map(select(. != null)) | max_by([.resets_at, .used_percentage])))
  | {updatedAt: (now | floor), rate_limits: .}' 2>/dev/null); then
  printf '%s\n' "$usage" > "$file.$$" && mv "$file.$$" "$file"
fi
exit 0
