import { execFile as nodeExecFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/tiff'
]);

export const ALLOWED_EXTENSIONS = Object.freeze([
  '.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.bmp', '.tiff', '.tif'
]);

const FORMAT_ALIASES = Object.freeze({
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  original: 'original'
});

const DEFAULT_CLI_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'cli',
  'pixlim-cli.js'
);

/**
 * Create a Ghost CMS image optimizer that shells out to cli/pixlim-cli.js.
 * Uses execFile (never a shell) and a `--` separator so uploaded file names
 * cannot be interpreted as options or shell syntax.
 *
 * Typical use inside a Ghost storage adapter:
 *   const saved = await baseAdapter.save(file, targetDir);
 *   await optimizer.optimize({ path: file.path, mimeType: file.type });
 */
export function createGhostImageOptimizer(options = {}) {
  const {
    cliPath = DEFAULT_CLI_PATH,
    nodePath = process.execPath,
    format = 'original',
    quality = 82,
    execFile = nodeExecFile,
    timeoutMs = 60_000,
    allowedMimeTypes = ALLOWED_MIME_TYPES,
    allowedExtensions = ALLOWED_EXTENSIONS
  } = options;

  const normalizedFormat = FORMAT_ALIASES[String(format).trim().toLowerCase()];
  if (!normalizedFormat) {
    throw new Error(`Unsupported format: "${format}". Supported: ${Object.keys(FORMAT_ALIASES).join(', ')}`);
  }
  const q = Number(quality);
  if (!Number.isFinite(q) || q < 1 || q > 100) {
    throw new Error(`Invalid quality: "${quality}". Expected a number between 1 and 100.`);
  }
  if (typeof execFile !== 'function') {
    throw new Error('execFile option must be a function');
  }
  if (typeof cliPath !== 'string' || !cliPath) {
    throw new Error('cliPath must be a non-empty string');
  }

  const mimes = new Set(allowedMimeTypes.map((m) => m.toLowerCase()));
  const exts = new Set(allowedExtensions.map((e) => e.toLowerCase()));

  function isSupportedImage(filePath, mimeType) {
    if (typeof filePath !== 'string' || !filePath) return false;
    if (typeof mimeType !== 'string') return false;
    const mime = mimeType.split(';')[0].trim().toLowerCase();
    return mimes.has(mime) && exts.has(path.extname(filePath).toLowerCase());
  }

  function buildArgs(filePath) {
    return [
      cliPath,
      '--format', normalizedFormat,
      '--quality', String(Math.round(q)),
      '--overwrite',
      '--',
      filePath
    ];
  }

  function optimize(upload = {}) {
    const filePath = upload.path;
    if (!isSupportedImage(filePath, upload.mimeType)) {
      return Promise.resolve({ skipped: true, reason: 'not-a-supported-image', path: filePath ?? null });
    }
    const args = buildArgs(filePath);
    return new Promise((resolve, reject) => {
      execFile(nodePath, args, { timeout: timeoutMs, windowsHide: true, shell: false }, (err, stdout, stderr) => {
        if (err) return reject(err);
        resolve({ skipped: false, path: filePath, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      });
    });
  }

  return { optimize, buildArgs, isSupportedImage };
}
