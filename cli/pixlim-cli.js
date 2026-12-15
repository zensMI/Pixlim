#!/usr/bin/env node

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const VERSION = '1.1.0';

export const SUPPORTED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.gif',
  '.bmp',
  '.tiff',
  '.tif'
]);

export const FORMAT_ALIASES = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  original: 'original'
};

export const PRESETS = {
  web: {
    format: 'webp',
    target: '300kb',
    maxWidth: 1920,
    maxHeight: 1920,
    quality: 82
  },
  ecommerce: {
    format: 'webp',
    target: '200kb',
    maxWidth: 1200,
    maxHeight: 1200,
    quality: 80
  },
  whatsapp: {
    format: 'jpeg',
    target: '300kb',
    maxWidth: 1600,
    maxHeight: 1600,
    quality: 78
  },
  avatar: {
    format: 'webp',
    target: '100kb',
    maxWidth: 512,
    maxHeight: 512,
    quality: 80
  },
  email: {
    format: 'jpeg',
    target: '150kb',
    maxWidth: 1024,
    maxHeight: 1024,
    quality: 75
  },
  thumbnail: {
    format: 'webp',
    target: '50kb',
    maxWidth: 400,
    maxHeight: 400,
    quality: 75
  },
  hq: {
    format: 'avif',
    target: '1mb',
    maxWidth: 2560,
    maxHeight: 2560,
    quality: 85
  }
};

export const DEFAULT_CONFIG = {
  format: 'webp',
  target: null,
  quality: 82,
  maxWidth: null,
  maxHeight: null,
  recursive: false,
  watch: false,
  overwrite: false,
  suffix: '-otimizada',
  outDir: null,
  dryRun: false,
  json: false
};

/**
 * Parse human-readable size strings like "300kb", "1.5mb", "500b", or raw numbers.
 * Returns integer bytes or null when input is null/empty.
 */
export function parseTargetSize(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`Invalid target size: ${value}`);
    }
    return Math.round(value);
  }
  const str = String(value).trim().toLowerCase();
  const match = str.match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/);
  if (!match) {
    throw new Error(`Invalid target size: "${value}". Use e.g. 300kb, 1.5mb, or 51200.`);
  }
  const num = Number(match[1]);
  const unit = match[2] || 'b';
  const multipliers = {
    b: 1,
    kb: 1024,
    mb: 1024 * 1024,
    gb: 1024 * 1024 * 1024
  };
  const bytes = Math.round(num * multipliers[unit]);
  if (bytes <= 0) {
    throw new Error(`Target size must be positive: "${value}"`);
  }
  return bytes;
}

/**
 * Normalize image format string.
 */
export function normalizeFormat(format) {
  if (!format) return 'webp';
  const key = String(format).trim().toLowerCase();
  if (!FORMAT_ALIASES[key]) {
    throw new Error(`Unsupported format: "${format}". Supported: ${Object.keys(FORMAT_ALIASES).join(', ')}`);
  }
  return FORMAT_ALIASES[key];
}

/**
 * Resolve preset configuration by name.
 */
export function resolvePreset(name) {
  if (!name) return {};
  const key = String(name).trim().toLowerCase();
  const preset = PRESETS[key];
  if (!preset) {
    throw new Error(`Unknown preset: "${name}". Available: ${Object.keys(PRESETS).join(', ')}`);
  }
  return { ...preset };
}

/**
 * Parse CLI arguments into an options object.
 */
export function parseArgs(argv = []) {
  const args = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      args.push(...argv.slice(i + 1));
      break;
    }
    if (!token.startsWith('-') || token === '-') {
      args.push(token);
      continue;
    }

    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      const rawKey = eqIdx !== -1 ? token.slice(2, eqIdx) : token.slice(2);
      let val = eqIdx !== -1 ? token.slice(eqIdx + 1) : undefined;

      switch (rawKey) {
        case 'help':
          flags.help = true;
          break;
        case 'version':
          flags.version = true;
          break;
        case 'recursive':
          flags.recursive = true;
          break;
        case 'watch':
          flags.watch = true;
          break;
        case 'overwrite':
          flags.overwrite = true;
          break;
        case 'dry-run':
          flags.dryRun = true;
          break;
        case 'json':
          flags.json = true;
          break;
        case 'target':
          val ??= argv[++i];
          flags.target = val;
          break;
        case 'format':
          val ??= argv[++i];
          flags.format = val;
          break;
        case 'preset':
          val ??= argv[++i];
          flags.preset = val;
          break;
        case 'quality':
          val ??= argv[++i];
          flags.quality = Number(val);
          break;
        case 'max-width':
          val ??= argv[++i];
          flags.maxWidth = Number(val);
          break;
        case 'max-height':
          val ??= argv[++i];
          flags.maxHeight = Number(val);
          break;
        case 'output':
          val ??= argv[++i];
          flags.outDir = val;
          break;
        case 'suffix':
          val ??= argv[++i];
          flags.suffix = val;
          break;
        case 'config':
          val ??= argv[++i];
          flags.config = val;
          break;
        default:
          throw new Error(`Unknown option: --${rawKey}`);
      }
    } else {
      const short = token.slice(1);
      for (let j = 0; j < short.length; j++) {
        const ch = short[j];
        switch (ch) {
          case 'h':
            flags.help = true;
            break;
          case 'v':
            flags.version = true;
            break;
          case 'r':
            flags.recursive = true;
            break;
          case 'w':
            flags.watch = true;
            break;
          case 't':
            flags.target = argv[++i];
            break;
          case 'f':
            flags.format = argv[++i];
            break;
          case 'p':
            flags.preset = argv[++i];
            break;
          case 'q':
            flags.quality = Number(argv[++i]);
            break;
          case 'o':
            flags.outDir = argv[++i];
            break;
          case 'c':
            flags.config = argv[++i];
            break;
          default:
            throw new Error(`Unknown option: -${ch}`);
        }
      }
    }
  }

  return { inputs: args, flags };
}

/**
 * Load `.pixlimrc.json` from explicit path, target directory, or cwd.
 */
export async function loadConfig({ configPath = null, searchDirs = [] } = {}) {
  if (configPath) {
    const raw = await fs.readFile(configPath, 'utf8');
    return { path: configPath, data: JSON.parse(raw) };
  }

  const dirs = [...new Set([...searchDirs, process.cwd()])];
  for (const dir of dirs) {
    const candidate = path.join(dir, '.pixlimrc.json');
    try {
      const raw = await fs.readFile(candidate, 'utf8');
      return { path: candidate, data: JSON.parse(raw) };
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  return { path: null, data: {} };
}

/**
 * Merge defaults -> .pixlimrc.json -> preset -> CLI flags.
 */
export function resolveOptions(flags = {}, rcConfig = {}) {
  const presetName = flags.preset ?? rcConfig.preset ?? null;
  const presetOpts = presetName ? resolvePreset(presetName) : {};

  const merged = {
    ...DEFAULT_CONFIG,
    ...rcConfig,
    ...presetOpts,
    ...Object.fromEntries(Object.entries(flags).filter(([, v]) => v !== undefined))
  };

  merged.format = normalizeFormat(merged.format);
  merged.targetBytes = parseTargetSize(merged.target);
  return merged;
}

/**
 * Determine output file path for a given input file and options.
 */
export function buildOutputPath(inputPath, options) {
  const dir = options.outDir ? path.resolve(options.outDir) : path.dirname(inputPath);
  const ext = path.extname(inputPath);
  const base = path.basename(inputPath, ext);

  let targetExt;
  if (options.format === 'original') {
    targetExt = options.overwrite && !options.outDir ? ext : ext.toLowerCase();
  } else if (options.format === 'jpeg') {
    targetExt = '.jpg';
  } else {
    targetExt = `.${options.format}`;
  }

  if (options.overwrite && !options.outDir) {
    return path.join(dir, `${base}${targetExt}`);
  }

  const suffix = options.suffix ?? '-otimizada';
  const cleanBase = suffix && base.endsWith(suffix) ? base : `${base}${suffix}`;
  return path.join(dir, `${cleanBase}${targetExt}`);
}

/**
 * Collect image files from a file or directory (optionally recursive).
 */
export async function collectImageFiles(inputPaths, { recursive = false, suffix = '-otimizada' } = {}) {
  const results = [];

  async function walk(targetPath) {
    const stat = await fs.stat(targetPath);
    if (stat.isFile()) {
      const ext = path.extname(targetPath).toLowerCase();
      if (SUPPORTED_EXTENSIONS.has(ext)) {
        results.push(path.resolve(targetPath));
      }
      return;
    }

    if (stat.isDirectory()) {
      const entries = await fs.readdir(targetPath, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(targetPath, entry.name);
        if (entry.isDirectory()) {
          if (recursive && entry.name !== 'node_modules' && entry.name !== '.git') {
            await walk(fullPath);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          const base = path.basename(entry.name, ext);
          if (SUPPORTED_EXTENSIONS.has(ext) && !(suffix && base.endsWith(suffix))) {
            results.push(path.resolve(fullPath));
          }
        }
      }
    }
  }

  for (const p of inputPaths) {
    await walk(p);
  }
  return results;
}

/**
 * Create a Sharp-backed adapter when sharp is installed.
 */
export async function createSharpAdapter() {
  const mod = await import('sharp');
  const sharp = mod.default || mod;

  return {
    name: 'sharp',
    async encode(inputBuffer, { format, quality = 82, maxWidth = null, maxHeight = null, inputFormat = 'jpeg' }) {
      let pipeline = sharp(inputBuffer).rotate();
      if (maxWidth || maxHeight) {
        pipeline = pipeline.resize({
          width: maxWidth || undefined,
          height: maxHeight || undefined,
          fit: 'inside',
          withoutEnlargement: true
        });
      }

      const targetFormat = format === 'original' ? inputFormat : format;
      switch (targetFormat) {
        case 'webp':
          pipeline = pipeline.webp({ quality });
          break;
        case 'avif':
          pipeline = pipeline.avif({ quality });
          break;
        case 'png':
          pipeline = pipeline.png({ compressionLevel: 9, palette: true, quality });
          break;
        case 'jpeg':
        case 'jpg':
        default:
          pipeline = pipeline.jpeg({ quality, mozjpeg: true });
          break;
      }

      const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
      return {
        buffer: data,
        width: info.width,
        height: info.height,
        format: info.format
      };
    }
  };
}

/**
 * Zero-dependency fallback adapter when Sharp is not installed.
 * Preserves bytes when no Sharp is available and reports adapter='fallback'.
 */
export function createFallbackAdapter() {
  return {
    name: 'fallback',
    async encode(inputBuffer, { format }) {
      return {
        buffer: inputBuffer,
        width: null,
        height: null,
        format: format === 'original' ? 'original' : format
      };
    }
  };
}

/**
 * Resolve the active image adapter (Sharp if installed, otherwise fallback).
 */
export async function resolveAdapter() {
  try {
    return await createSharpAdapter();
  } catch {
    return createFallbackAdapter();
  }
}

/**
 * Compress buffer with binary search on quality when targetBytes is specified.
 */
export async function compressBufferToTarget(inputBuffer, options, adapter) {
  const { targetBytes, format, quality = 82, maxWidth = null, maxHeight = null, inputFormat = 'jpeg' } = options;

  if (!targetBytes) {
    const res = await adapter.encode(inputBuffer, { format, quality, maxWidth, maxHeight, inputFormat });
    return { ...res, quality };
  }

  let lo = 10;
  let hi = 95;
  let best = null;

  for (let iter = 0; iter < 7 && lo <= hi; iter++) {
    const mid = Math.floor((lo + hi) / 2);
    const attempt = await adapter.encode(inputBuffer, {
      format,
      quality: mid,
      maxWidth,
      maxHeight,
      inputFormat
    });

    if (attempt.buffer.length <= targetBytes) {
      best = { ...attempt, quality: mid };
      lo = mid + 1;
    } else {
      hi = mid - 1;
      if (!best || attempt.buffer.length < best.buffer.length) {
        best = { ...attempt, quality: mid };
      }
    }
  }

  return best;
}

/**
 * Compress a single image file on disk.
 */
export async function compressFile(inputPath, options, adapter) {
  const inputBuffer = await fs.readFile(inputPath);
  const ext = path.extname(inputPath).toLowerCase().replace('.', '');
  const inputFormat = ext === 'jpg' ? 'jpeg' : ext;
  const outputPath = buildOutputPath(inputPath, options);

  const result = await compressBufferToTarget(
    inputBuffer,
    {
      targetBytes: options.targetBytes,
      format: options.format,
      quality: options.quality,
      maxWidth: options.maxWidth,
      maxHeight: options.maxHeight,
      inputFormat
    },
    adapter
  );

  if (!options.dryRun) {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, result.buffer);
  }

  const originalBytes = inputBuffer.length;
  const outputBytes = result.buffer.length;
  const savingsPct = originalBytes > 0
    ? Number((((originalBytes - outputBytes) / originalBytes) * 100).toFixed(1))
    : 0;

  return {
    inputPath,
    outputPath,
    originalBytes,
    outputBytes,
    savingsPct,
    quality: result.quality,
    adapter: adapter.name,
    dryRun: Boolean(options.dryRun)
  };
}

/**
 * Watch directories/files for new or modified images and optimize automatically.
 * Returns a handle with close() for clean shutdown.
 */
export function watchInputs(inputPaths, options, adapter, { onResult, onError, debounceMs = 150 } = {}) {
  const watchers = [];
  const timers = new Map();
  const suffix = options.suffix ?? '-otimizada';

  for (const target of inputPaths) {
    const watcher = fsSync.watch(target, { recursive: Boolean(options.recursive) }, (_eventType, filename) => {
      if (!filename) return;
      const fullPath = fsSync.statSync(target, { throwIfNoEntry: false })?.isDirectory()
        ? path.resolve(target, filename)
        : path.resolve(target);

      const ext = path.extname(fullPath).toLowerCase();
      const base = path.basename(fullPath, ext);
      if (!SUPPORTED_EXTENSIONS.has(ext)) return;
      if (suffix && base.endsWith(suffix)) return;

      if (timers.has(fullPath)) clearTimeout(timers.get(fullPath));
      timers.set(
        fullPath,
        setTimeout(async () => {
          timers.delete(fullPath);
          try {
            if (!fsSync.existsSync(fullPath)) return;
            const res = await compressFile(fullPath, options, adapter);
            onResult?.(res);
          } catch (err) {
            onError?.(err, fullPath);
          }
        }, debounceMs)
      );
    });
    watchers.push(watcher);
  }

  return {
    close() {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      for (const w of watchers) w.close();
    }
  };
}

export function getHelpText() {
  return `pixlim-cli v${VERSION} — Otimizador de imagens local Pixlim

Uso:
  pixlim [arquivos|pastas] [opções]

Opções:
  -t, --target <tamanho>   Tamanho alvo (ex: 300kb, 1.5mb)
  -f, --format <formato>   webp | avif | jpeg | png | original (padrão: webp)
  -p, --preset <nome>      web | ecommerce | whatsapp | avatar | email | thumbnail | hq
  -q, --quality <1-100>    Qualidade inicial (padrão: 82)
      --max-width <px>     Largura máxima mantendo proporção
      --max-height <px>    Altura máxima mantendo proporção
  -r, --recursive          Processa subpastas recursivamente
  -w, --watch              Observa pasta e otimiza novas imagens automaticamente
  -o, --output <pasta>     Pasta de saída
      --suffix <texto>     Sufixo do arquivo gerado (padrão: -otimizada)
      --overwrite          Sobrescreve arquivo original
  -c, --config <arquivo>   Caminho para .pixlimrc.json
      --dry-run            Simula sem gravar arquivos
      --json               Saída em JSON
  -v, --version            Exibe versão
  -h, --help               Exibe esta ajuda
`;
}

export async function runCli(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr, adapter = null } = {}) {
  const { inputs, flags } = parseArgs(argv);

  if (flags.help) {
    stdout.write(getHelpText());
    return { exitCode: 0, results: [] };
  }

  if (flags.version) {
    stdout.write(`${VERSION}\n`);
    return { exitCode: 0, results: [] };
  }

  const targetInputs = inputs.length > 0 ? inputs : ['.'];
  const searchDirs = targetInputs.map((p) => {
    try {
      return fsSync.statSync(p).isDirectory() ? path.resolve(p) : path.dirname(path.resolve(p));
    } catch {
      return process.cwd();
    }
  });

  const rc = await loadConfig({ configPath: flags.config || null, searchDirs });
  const options = resolveOptions(flags, rc.data);
  const activeAdapter = adapter || (await resolveAdapter());

  const files = await collectImageFiles(targetInputs, {
    recursive: options.recursive,
    suffix: options.overwrite ? '' : options.suffix
  });

  const results = [];
  for (const file of files) {
    const res = await compressFile(file, options, activeAdapter);
    results.push(res);
    if (!options.json) {
      stdout.write(`[${res.adapter}] ${path.basename(res.inputPath)} -> ${path.basename(res.outputPath)} (${res.originalBytes}B -> ${res.outputBytes}B, ${res.savingsPct}%)\n`);
    }
  }

  if (options.json) {
    stdout.write(`${JSON.stringify({ adapter: activeAdapter.name, count: results.length, results }, null, 2)}\n`);
  }

  if (options.watch) {
    stdout.write(`Watching ${targetInputs.join(', ')} for image changes...\n`);
    const watcher = watchInputs(targetInputs, options, activeAdapter, {
      onResult: (res) => {
        stdout.write(`[watch:${res.adapter}] ${path.basename(res.inputPath)} -> ${path.basename(res.outputPath)} (${res.outputBytes}B)\n`);
      },
      onError: (err, file) => {
        stderr.write(`[watch:error] ${file}: ${err.message}\n`);
      }
    });
    return { exitCode: 0, results, watcher };
  }

  return { exitCode: 0, results };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(fsSync.realpathSync(process.argv[1])).href;
if (isMain) {
  runCli().catch((err) => {
    process.stderr.write(`Erro: ${err.message}\n`);
    process.exit(1);
  });
}
