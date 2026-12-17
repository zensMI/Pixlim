# Pixlim for WordPress & Ghost

Optimize images on upload with the local Pixlim CLI (`cli/pixlim-cli.js`). Nothing leaves your server.

Both integrations call the CLI as `node pixlim-cli.js --format original --quality <n> --overwrite -- <file>`, i.e. the image is re-encoded **in place** in its original format. The `--` separator stops file names from being read as options.

## WordPress — `pixlim-optimizer.php`

1. Copy `pixlim-optimizer.php` to `wp-content/plugins/pixlim-optimizer/` and activate it.
2. In `wp-config.php` point the plugin at the CLI (required; the plugin does nothing without it):
   ```php
   define( 'PIXLIM_CLI_PATH', '/opt/pixlim/cli/pixlim-cli.js' );
   define( 'PIXLIM_NODE_PATH', '/usr/bin/node' ); // optional, defaults to "node"
   ```
3. Optional quality filter: `add_filter( 'pixlim_quality', fn() => 75 );`

The plugin hooks `wp_handle_upload`, only touches `jpg/jpeg/png/webp/avif/gif/bmp/tif/tiff` whose MIME type matches, escapes every argument with `escapeshellarg()`, and never blocks an upload if optimization fails (errors go to `error_log`). Requires `exec()` to be enabled and Node.js + `sharp` installed on the host.

## Ghost — `ghost-adapter.js`

```js
import { createGhostImageOptimizer } from './integrations/wordpress/ghost-adapter.js';

const optimizer = createGhostImageOptimizer({
  cliPath: '/opt/pixlim/cli/pixlim-cli.js', // default: ../../cli/pixlim-cli.js
  quality: 80,                              // 1-100, default 82
  format: 'original'                        // or webp | avif | jpeg | png
});

// Inside a custom Ghost storage adapter, after the base adapter saved the file:
const result = await optimizer.optimize({ path: file.path, mimeType: file.type });
// -> { skipped: true, reason: 'not-a-supported-image' } for pdf/video/svg/etc.
```

Uses `child_process.execFile` (no shell). The `execFile`, `nodePath`, `timeoutMs`, `allowedMimeTypes` and `allowedExtensions` options are overridable. Note: if you pick a `format` other than `original`, the CLI writes `<name>.<ext>` next to the source, so the stored file name may change.
