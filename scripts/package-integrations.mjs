import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createZipBlob } from '../src/core/zip.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

const CONTENT_TYPES = Object.freeze({
  json: 'application/json',
  js: 'application/javascript',
  mjs: 'application/javascript',
  md: 'text/markdown',
  txt: 'text/plain',
  xml: 'text/xml',
  vsixmanifest: 'text/xml',
  png: 'image/png',
  svg: 'image/svg+xml'
});

const WORDPRESS_FILES = Object.freeze([
  'pixlim-optimizer.php',
  'ghost-adapter.js',
  'README.md'
]);

const VSCODE_FILES = Object.freeze([
  'package.json',
  'extension.js',
  'cli-args.js',
  'README.md'
]);

const TAURI_REQUIRED_FILES = Object.freeze([
  'desktop/src-tauri/Cargo.toml',
  'desktop/src-tauri/tauri.conf.json',
  'desktop/src-tauri/build.rs',
  'desktop/src-tauri/src/main.rs'
]);

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readBytes(filePath) {
  const buf = await readFile(filePath);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

async function listFilesSorted(dirPath, prefix = '') {
  const entries = await readdir(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const files = [];
  for (const entry of entries) {
    if (entry.name === 'target' || entry.name === '.DS_Store') continue;
    const absPath = path.join(dirPath, entry.name);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...await listFilesSorted(absPath, relPath));
    } else if (entry.isFile()) {
      files.push({ absPath, relPath });
    }
  }
  return files;
}

async function writeZipEntries(outputPath, entries) {
  const blob = await createZipBlob(entries);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, bytes);
  return {
    outputPath,
    bytes: bytes.byteLength,
    sha256: sha256Hex(bytes),
    entries: entries.map((entry) => entry.name)
  };
}

/**
 * Build `[Content_Types].xml` for a VS Code VSIX (OPC) archive.
 *
 * @param {string[]} entryNames
 * @returns {string}
 */
export function buildVsixContentTypesXml(entryNames) {
  const extensions = new Set(['vsixmanifest']);
  for (const name of entryNames) {
    const ext = path.posix.extname(name).replace(/^\./, '').toLowerCase();
    if (ext) extensions.add(ext);
  }

  const defaults = [...extensions]
    .sort((a, b) => a.localeCompare(b))
    .map((ext) => {
      const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
      return `  <Default Extension="${escapeXml(ext)}" ContentType="${escapeXml(contentType)}" />`;
    });

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    ...defaults,
    '</Types>',
    ''
  ].join('\n');
}

/**
 * Build `extension.vsixmanifest` XML from VS Code `package.json` metadata.
 *
 * @param {object} manifest
 * @returns {string}
 */
export function buildVsixManifestXml(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new TypeError('VS Code package.json manifest must be an object');
  }
  for (const field of ['name', 'version', 'publisher']) {
    if (typeof manifest[field] !== 'string' || !manifest[field].trim()) {
      throw new Error(`VS Code package.json is missing required "${field}"`);
    }
  }

  const categories = Array.isArray(manifest.categories) && manifest.categories.length > 0
    ? manifest.categories.join(',')
    : 'Other';
  const displayName = manifest.displayName || manifest.name;
  const description = manifest.description || '';

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">',
    '  <Metadata>',
    `    <Identity Language="en-US" Id="${escapeXml(manifest.name)}" Version="${escapeXml(manifest.version)}" Publisher="${escapeXml(manifest.publisher)}" />`,
    `    <DisplayName>${escapeXml(displayName)}</DisplayName>`,
    `    <Description xml:space="preserve">${escapeXml(description)}</Description>`,
    `    <Categories>${escapeXml(categories)}</Categories>`,
    '  </Metadata>',
    '  <Installation>',
    '    <InstallationTarget Id="Microsoft.VisualStudio.Code" />',
    '  </Installation>',
    '  <Dependencies />',
    '  <Assets>',
    '    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />',
    '    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />',
    '  </Assets>',
    '</PackageManifest>',
    ''
  ].join('\n');
}

/**
 * Verify that `desktop/src-tauri/` has the required Cargo/Tauri crate files.
 *
 * @param {string} [rootDir=DEFAULT_ROOT_DIR]
 */
export async function verifyTauriReadiness(rootDir = DEFAULT_ROOT_DIR) {
  for (const relPath of TAURI_REQUIRED_FILES) {
    const absPath = path.join(rootDir, relPath);
    const info = await stat(absPath).catch(() => null);
    if (!info || !info.isFile()) {
      throw new Error(`Missing required Tauri file: ${relPath}`);
    }
  }

  const cargoToml = await readFile(path.join(rootDir, 'desktop/src-tauri/Cargo.toml'), 'utf8');
  const nameMatch = cargoToml.match(/^\s*name\s*=\s*"([^"]+)"/m);
  if (!nameMatch) {
    throw new Error('desktop/src-tauri/Cargo.toml is missing [package] name');
  }
  if (!/^\s*tauri\s*=/m.test(cargoToml)) {
    throw new Error('desktop/src-tauri/Cargo.toml is missing tauri dependency');
  }

  const tauriConfRaw = await readFile(path.join(rootDir, 'desktop/src-tauri/tauri.conf.json'), 'utf8');
  const tauriConf = JSON.parse(tauriConfRaw);
  if (!tauriConf.productName || !tauriConf.identifier || !tauriConf.version) {
    throw new Error('desktop/src-tauri/tauri.conf.json is missing productName, identifier, or version');
  }

  const buildRs = await readFile(path.join(rootDir, 'desktop/src-tauri/build.rs'), 'utf8');
  if (!buildRs.includes('tauri_build::build')) {
    throw new Error('desktop/src-tauri/build.rs must invoke tauri_build::build()');
  }

  const mainRs = await readFile(path.join(rootDir, 'desktop/src-tauri/src/main.rs'), 'utf8');
  if (!/\bfn\s+main\s*\(/.test(mainRs)) {
    throw new Error('desktop/src-tauri/src/main.rs must define fn main()');
  }

  return {
    crateName: nameMatch[1],
    tauriConf
  };
}

/**
 * Package the WordPress plugin + Ghost adapter zip.
 */
export async function packageWordPressPlugin(rootDir = DEFAULT_ROOT_DIR, outputDir = path.join(rootDir, 'dist/packages')) {
  const sourceDir = path.join(rootDir, 'integrations/wordpress');
  const entries = await Promise.all(WORDPRESS_FILES.map(async (filename) => ({
    name: `pixlim-optimizer/${filename}`,
    data: await readBytes(path.join(sourceDir, filename))
  })));

  return writeZipEntries(path.join(outputDir, 'pixlim-optimizer-wp.zip'), entries);
}

/**
 * Package the VS Code extension as a pure-Node VSIX archive.
 */
export async function packageVsixExtension(rootDir = DEFAULT_ROOT_DIR, outputDir = path.join(rootDir, 'dist/packages')) {
  const sourceDir = path.join(rootDir, 'integrations/vscode');
  const encoder = new TextEncoder();

  const extensionEntries = await Promise.all(VSCODE_FILES.map(async (filename) => ({
    name: `extension/${filename}`,
    data: await readBytes(path.join(sourceDir, filename))
  })));

  const pkgRaw = await readFile(path.join(sourceDir, 'package.json'), 'utf8');
  const pkgManifest = JSON.parse(pkgRaw);

  const vsixManifestXml = buildVsixManifestXml(pkgManifest);
  const contentTypesXml = buildVsixContentTypesXml(extensionEntries.map((entry) => entry.name));

  const entries = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: 'extension.vsixmanifest', data: encoder.encode(vsixManifestXml) },
    ...extensionEntries
  ];

  return writeZipEntries(path.join(outputDir, 'pixlim-vscode.vsix'), entries);
}

/**
 * Package Raycast, Alfred, and Apple Shortcuts integration files.
 */
export async function packageRaycastShortcuts(rootDir = DEFAULT_ROOT_DIR, outputDir = path.join(rootDir, 'dist/packages')) {
  const raycastFiles = await listFilesSorted(path.join(rootDir, 'integrations/raycast'), 'raycast');
  const shortcutFiles = await listFilesSorted(path.join(rootDir, 'integrations/shortcuts'), 'shortcuts');

  const allFiles = [...raycastFiles, ...shortcutFiles];
  const entries = await Promise.all(allFiles.map(async ({ absPath, relPath }) => ({
    name: relPath,
    data: await readBytes(absPath)
  })));

  return writeZipEntries(path.join(outputDir, 'pixlim-raycast-shortcuts.zip'), entries);
}

/**
 * Package Tauri desktop sources and a generated bundle manifest.
 */
export async function packageDesktopBundle(rootDir = DEFAULT_ROOT_DIR, outputDir = path.join(rootDir, 'dist/packages')) {
  const { crateName, tauriConf } = await verifyTauriReadiness(rootDir);
  const desktopFiles = await listFilesSorted(path.join(rootDir, 'desktop'), 'desktop');

  const sourceEntries = await Promise.all(desktopFiles.map(async ({ absPath, relPath }) => ({
    name: relPath,
    data: await readBytes(absPath)
  })));

  const manifestPayload = {
    schemaVersion: 1,
    productName: tauriConf.productName,
    identifier: tauriConf.identifier,
    version: tauriConf.version,
    crateName,
    frontendDist: tauriConf.build?.frontendDist ?? '../../dist',
    targets: tauriConf.bundle?.targets ?? 'all',
    ready: true,
    files: sourceEntries.map((entry) => ({
      path: entry.name,
      bytes: entry.data.byteLength,
      sha256: sha256Hex(entry.data)
    }))
  };

  const manifestBytes = new TextEncoder().encode(`${JSON.stringify(manifestPayload, null, 2)}\n`);
  const entries = [
    { name: 'desktop/bundle-manifest.json', data: manifestBytes },
    ...sourceEntries
  ];

  return writeZipEntries(path.join(outputDir, 'pixlim-desktop-bundle.zip'), entries);
}

/**
 * Read entry names from a ZIP archive Central Directory for pure-Node structural verification.
 *
 * @param {Uint8Array} bytes
 * @returns {string[]}
 */
export function listZipEntryNames(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 22) {
    throw new Error('Archive too small to be a valid ZIP file');
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP End of Central Directory signature not found');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();
  const names = [];

  let cursor = centralOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error(`Invalid Central Directory header at offset ${cursor}`);
    }
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    if (localOffset + 30 > bytes.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid Local File Header at offset ${localOffset}`);
    }
    const nameStart = cursor + 46;
    names.push(decoder.decode(bytes.subarray(nameStart, nameStart + nameLen)));
    cursor = nameStart + nameLen + extraLen + commentLen;
  }

  return names;
}

/**
 * Verify a ZIP/VSIX file via pure-Node Central Directory inspection and `unzip -t` when available.
 *
 * @param {string} archivePath
 * @returns {Promise<{ entries: string[], unzipTested: boolean }>}
 */
export async function verifyArchiveIntegrity(archivePath) {
  const bytes = await readBytes(archivePath);
  const entries = listZipEntryNames(bytes);

  let unzipTested = false;
  try {
    await execFileAsync('unzip', ['-t', archivePath]);
    unzipTested = true;
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      throw new Error(`unzip -t failed for ${archivePath}: ${error.stderr || error.message}`);
    }
  }

  return { entries, unzipTested };
}

/**
 * Build and verify all 4 M20 integration distributable packages.
 *
 * @param {object} [options]
 * @param {string} [options.rootDir]
 * @param {string} [options.outputDir]
 */
export async function packageAllIntegrations(options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT_DIR;
  const outputDir = options.outputDir ?? path.join(rootDir, 'dist/packages');

  await mkdir(outputDir, { recursive: true });

  const built = [
    await packageWordPressPlugin(rootDir, outputDir),
    await packageVsixExtension(rootDir, outputDir),
    await packageRaycastShortcuts(rootDir, outputDir),
    await packageDesktopBundle(rootDir, outputDir)
  ];

  const packages = [];
  for (const pkg of built) {
    const verification = await verifyArchiveIntegrity(pkg.outputPath);
    packages.push({
      file: path.relative(rootDir, pkg.outputPath).replace(/\\/g, '/'),
      outputPath: pkg.outputPath,
      bytes: pkg.bytes,
      sha256: pkg.sha256,
      entries: verification.entries,
      unzipTested: verification.unzipTested
    });
  }

  return {
    outputDir,
    packages
  };
}

const isMain = Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const jsonOutput = process.argv.includes('--json');
  const result = await packageAllIntegrations();

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Packaged ${result.packages.length} integration archives into ${result.outputDir}:`);
    for (const pkg of result.packages) {
      const checkLabel = pkg.unzipTested ? 'unzip -t OK' : 'zip header OK';
      console.log(`- ${pkg.file} (${pkg.bytes} bytes, ${pkg.entries.length} entries, ${checkLabel})`);
    }
  }
}
