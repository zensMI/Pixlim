# Pixlim for VS Code

Optimize and convert images locally (`WebP`, `AVIF`, `JPEG`, `PNG`, or `original`) directly from the VS Code Explorer without uploading files.

## Commands

- **Pixlim: Optimize Image** (`pixlim.optimizeImage`) — Right-click any image in the Explorer (`png`, `jpg`, `jpeg`, `webp`, `avif`, `gif`, `bmp`, `tif`, `tiff`) or run from the Command Palette.
- **Pixlim: Optimize Folder Images** (`pixlim.optimizeFolder`) — Right-click a folder in the Explorer to optimize all supported images recursively.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `pixlim.format` | `"webp"` | Target format: `webp`, `avif`, `jpeg`, `png`, or `original`. |
| `pixlim.quality` | `82` | Initial compression quality (`1`–`100`). |
| `pixlim.cliPath` | `"pixlim"` | Path to the `pixlim` binary or local `cli/pixlim-cli.js` script. |
| `pixlim.target` | `""` | Optional target file size (e.g. `300kb`, `1.5mb`). |
| `pixlim.overwrite` | `false` | Overwrite original images instead of adding a suffix. |
| `pixlim.suffix` | `"-otimizada"` | Output filename suffix when `pixlim.overwrite` is `false`. |

## Local Development

Point `pixlim.cliPath` to your local clone's `cli/pixlim-cli.js` (the extension runs `.js` / `.mjs` paths with Node automatically) or install `pixlim` globally.
