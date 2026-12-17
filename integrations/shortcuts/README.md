# Pixlim Apple Shortcuts recipe

`pixlim-shortcut.json` describes, step by step, an Apple Shortcut (macOS) that optimizes images with the local Pixlim CLI. It is a recipe spec, not a signed `.shortcut` file: build it once in the Shortcuts app by following the steps.

## Build it

1. New Shortcut → enable **Use as Quick Action** (Finder) and/or **Show in Share Sheet**; accept **Images** (multiple allowed).
2. Add **Ask for Input** (format: webp, avif, jpeg or png) and **Ask for Input** (Number, quality 1–100, default 82).
3. Add **Repeat with Each** over *Shortcut Input*.
4. Inside, add **Run Shell Script** (`/bin/zsh`, input passed *as arguments*) with the script from the `runshellscript` step in the JSON. Set `PIXLIM_CLI` (absolute path to `cli/pixlim-cli.js`) plus optionally `PIXLIM_FORMAT`/`PIXLIM_QUALITY` from the answers above, e.g. by prefixing `export PIXLIM_FORMAT="..."`.
5. After the loop, add **Show Notification**.

The script invokes `node pixlim-cli.js "<file>" --format <fmt> --quality <n>`, quoting every variable. Requires Node.js on the PATH used by Shortcuts.

For a ready-made command string, use `buildLauncherCommand(path, { target: 'shortcuts' })` from `../raycast/launcher.js`.
