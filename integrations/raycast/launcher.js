export const LAUNCHER_TARGETS = Object.freeze(['raycast', 'alfred', 'shortcuts']);
export const SUPPORTED_FORMATS = Object.freeze(['webp', 'avif', 'jpeg', 'png', 'original']);

const FORMAT_ALIASES = Object.freeze({
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  original: 'original'
});

export const DEFAULT_FORMAT = 'webp';
export const DEFAULT_QUALITY = 82;

const CLI_PATH = new URL('../../cli/pixlim-cli.js', import.meta.url).pathname;

/** POSIX single-quote escaping, safe for any string. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/**
 * Build the pixlim CLI invocation for a Raycast, Alfred or Apple Shortcuts launcher.
 * Returns { target, command, args, commandLine } where commandLine is shell-safe.
 */
export function buildLauncherCommand(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('filePath must be a non-empty string');
  }

  const target = options.target === undefined || options.target === null ? 'raycast' : String(options.target).toLowerCase();
  if (!LAUNCHER_TARGETS.includes(target)) {
    throw new Error(`Unsupported target: "${options.target}". Supported: ${LAUNCHER_TARGETS.join(', ')}`);
  }

  let format = DEFAULT_FORMAT;
  if (options.format !== undefined && options.format !== null) {
    const key = String(options.format).trim().toLowerCase();
    if (!FORMAT_ALIASES[key]) {
      throw new Error(`Unsupported format: "${options.format}". Supported: ${SUPPORTED_FORMATS.join(', ')}`);
    }
    format = FORMAT_ALIASES[key];
  }

  let quality = DEFAULT_QUALITY;
  if (options.quality !== undefined && options.quality !== null) {
    quality = Number(options.quality);
    if (!Number.isFinite(quality) || quality < 1 || quality > 100) {
      throw new Error(`Invalid quality: "${options.quality}". Expected a number between 1 and 100.`);
    }
    quality = Math.round(quality);
  }

  const cliPath = typeof options.cliPath === 'string' && options.cliPath.trim() ? options.cliPath : CLI_PATH;
  const args = [cliPath, '--format', format, '--quality', String(quality), '--', filePath];
  const commandLine = ['node', ...args].map(shellQuote).join(' ').replace(/^'node'/, 'node');

  return { target, command: 'node', args, commandLine };
}
