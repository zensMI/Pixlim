# Pixlim for Raycast & Alfred

Optimize images from your launcher using the local Pixlim CLI (`cli/pixlim-cli.js`). Nothing leaves your machine. Requires Node.js 18+ and `npm install` of the CLI dependencies in the repo root.

## Raycast

1. Open Raycast → Settings → Extensions → **Script Commands** → *Add Directories* and pick this folder (`integrations/raycast`).
2. Run **Optimize Image with Pixlim** and fill the arguments:
   - **Image or folder path** (required; `~/` is expanded)
   - **Format**: `webp` (default), `avif`, `jpeg`, `png`
   - **Quality**: 1–100 (default 82)
3. To use a CLI outside this repo, export `PIXLIM_CLI=/absolute/path/to/cli/pixlim-cli.js`.

The script runs `node cli/pixlim-cli.js <path> --format <fmt> --quality <n>`; all variables are double-quoted and inputs validated.

## Alfred

1. Import `alfred-workflow.json` contents into a new workflow (or paste it into the `info.plist` equivalent via *Workflows → + → Blank Workflow*, recreating the *Keyword* → *Run Script* chain it describes).
2. Set the workflow variable `PIXLIM_CLI` to the absolute path of `cli/pixlim-cli.js`; optionally `PIXLIM_FORMAT` and `PIXLIM_QUALITY`.
3. Type `pixlim <path>`.

## Programmatic launcher

`launcher.js` exports `buildLauncherCommand(filePath, options)` for `raycast`, `alfred` and `shortcuts` targets:

```js
import { buildLauncherCommand } from './launcher.js';
const { command, args, commandLine } = buildLauncherCommand('/tmp/a.png', { target: 'alfred', format: 'jpg', quality: 75 });
```

It rejects empty paths, unsupported formats (`webp`, `avif`, `jpeg`/`jpg`, `png`, `original`), qualities outside 1–100, and unknown targets. `commandLine` is POSIX-shell-quoted.
