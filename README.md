# Herdr Claude usage

A pane for the [Herdr](https://github.com/herdrdev/herdr-app) desktop app that shows your Claude Code plan limits. It sits in the left sidebar, under **Agents**.

- **Session (5h) and Week.** If Claude Code reports per-model weekly limits, those show up too.
- **How much is used, and when each limit resets.**
- **A tick on each bar** marks how much of the window has already passed. A bar that runs past its tick means you are using the limit faster than it renews.
- **Warnings:** a bar turns yellow and says "high" at 75%, and turns red and says "near limit" at 90%.
- **Folded sidebar:** the pane shrinks to the session percentage.

## Where the numbers come from

On each reply, Claude Code hands its status line a JSON object. For Pro and Max plans, that object includes `rate_limits`. The script `record.sh`, which ships with the mod, saves that part to `~/.config/herdr-app/claude-usage.json`, and the pane reads that file. Nothing here reads your credentials or calls the network.

Every Claude Code session reports the limits from the last reply it got. An idle session can therefore report old numbers. `record.sh` merges each report into the file rather than overwriting it:

- the window that resets later wins;
- within the same window, the higher percentage wins, since usage only goes up within a window.

The numbers move only while some Claude Code session is replying. When the data is more than 30 minutes old, the time in the pane's header turns yellow.

## Requirements

- The Herdr desktop app (built against 0.1.21).
- Claude Code with a Pro or Max plan.
- `jq`.

## Install

Keep the Herdr window open, then run:

```sh
git clone https://github.com/agnarok/herdr-claude-usage.git
cd herdr-claude-usage
./install.sh
```

The installer copies the `claude-usage` mod into `~/.config/herdr-app/mods/` and adds the pane under Agents in the layout on screen. Herdr rewrites the layouts it ships every time it starts, so a shipped layout such as `main` is first cloned as `main-usage` and the window switches to that clone. To use another layout, pass `--layout NAME`.

Run `./install.sh` again to update.

### Connect Claude Code's status line

**No status line yet:** run `./install.sh --statusline`. It sets Claude Code's status line to the recorder. The recorder prints nothing, so the status line stays empty.

**You already have a status line script:** the installer leaves it alone. Add one line to your script, right after it reads its input:

```sh
input=$(cat)
printf '%s' "$input" | sh ~/.config/herdr-app/mods/claude-usage/record.sh
```

### By hand

Add this block to a layout of your own, right after the `agents` block:

```json
{ "id": "usage", "type": "block", "size": { "px": 152 }, "content": { "mod": "claude-usage" } }
```

The pane resizes this block to fit the number of limits it shows.

## Uninstall

1. Remove the recorder line from your status line, or the `statusLine` entry in `~/.claude/settings.json` if the installer added it.
2. Run:

   ```sh
   herdr-app do layout.switch '{"name":"main"}'
   rm -rf ~/.config/herdr-app/mods/claude-usage ~/.config/herdr-app/layouts/main-usage.json
   rm -f ~/.config/herdr-app/claude-usage.json
   ```

If you installed into a layout of your own, delete the `usage` block from it instead of deleting the layout.
