import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  DEFAULT_ROOT_DIR,
  buildVsixContentTypesXml,
  buildVsixManifestXml,
  listZipEntryNames,
  packageAllIntegrations,
  verifyArchiveIntegrity,
  verifyTauriReadiness
} from '../scripts/package-integrations.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.resolve(ROOT_DIR, 'scripts/package-integrations.mjs');

async function readZipEntryText(archivePath, entryName) {
  const escapedPattern = entryName.replace(/[[\]*?]/g, '\\$&');
  const { stdout } = await execFileAsync('unzip', ['-p', archivePath, escapedPattern]);
  return stdout;
}

describe('VSIX XML metadata helpers', () => {
  it('builds [Content_Types].xml with OPC content types for packaged extensions', () => {
    const xml = buildVsixContentTypesXml([
      'extension/package.json',
      'extension/extension.js',
      'extension/README.md'
    ]);

    assert.match(xml, /xmlns="http:\/\/schemas\.openxmlformats\.org\/package\/2006\/content-types"/);
    assert.match(xml, /Extension="json" ContentType="application\/json"/);
    assert.match(xml, /Extension="js" ContentType="application\/javascript"/);
    assert.match(xml, /Extension="md" ContentType="text\/markdown"/);
    assert.match(xml, /Extension="vsixmanifest" ContentType="text\/xml"/);
  });

  it('builds extension.vsixmanifest from package.json and escapes XML characters', () => {
    const xml = buildVsixManifestXml({
      name: 'pixlim-vscode',
      displayName: 'Pixlim & Optimizer <Local>',
      description: 'Compress "images" locally',
      version: '1.1.0',
      publisher: 'pixlim',
      categories: ['Other']
    });

    assert.match(xml, /<Identity Language="en-US" Id="pixlim-vscode" Version="1\.1\.0" Publisher="pixlim" \/>/);
    assert.match(xml, /<DisplayName>Pixlim &amp; Optimizer &lt;Local&gt;<\/DisplayName>/);
    assert.match(xml, /<Description xml:space="preserve">Compress &quot;images&quot; locally<\/Description>/);
    assert.match(xml, /<InstallationTarget Id="Microsoft\.VisualStudio\.Code" \/>/);
    assert.match(xml, /Path="extension\/package\.json"/);
    assert.match(xml, /Path="extension\/README\.md"/);
  });

  it('rejects incomplete VS Code manifest objects', () => {
    assert.throws(() => buildVsixManifestXml(null), /manifest/i);
    assert.throws(() => buildVsixManifestXml({ name: 'a', version: '1.0.0' }), /publisher/i);
  });
});

describe('Tauri desktop readiness', () => {
  it('verifies desktop/src-tauri Cargo.toml, tauri.conf.json, build.rs, and src/main.rs', async () => {
    const readiness = await verifyTauriReadiness(DEFAULT_ROOT_DIR);
    assert.equal(readiness.crateName, 'pixlim-desktop');
    assert.equal(readiness.tauriConf.productName, 'Pixlim');
    assert.equal(readiness.tauriConf.identifier, 'com.pixlim.desktop');
  });
});

describe('packageAllIntegrations', () => {
  it('builds and verifies all 4 M20 distributable archives in a clean output directory', async () => {
    const tempOut = await mkdtemp(path.join(tmpdir(), 'pixlim-pkg-test-'));
    try {
      const result = await packageAllIntegrations({
        rootDir: ROOT_DIR,
        outputDir: tempOut
      });

      assert.equal(result.packages.length, 4);

      const byFile = new Map(
        result.packages.map((pkg) => [path.basename(pkg.outputPath), pkg])
      );

      // 1. WordPress plugin zip
      const wpPkg = byFile.get('pixlim-optimizer-wp.zip');
      assert.ok(wpPkg, 'pixlim-optimizer-wp.zip must be built');
      assert.ok(wpPkg.bytes > 0);
      assert.deepEqual(wpPkg.entries, [
        'pixlim-optimizer/pixlim-optimizer.php',
        'pixlim-optimizer/ghost-adapter.js',
        'pixlim-optimizer/README.md'
      ]);

      // 2. VS Code VSIX package
      const vsixPkg = byFile.get('pixlim-vscode.vsix');
      assert.ok(vsixPkg, 'pixlim-vscode.vsix must be built');
      assert.deepEqual(vsixPkg.entries, [
        '[Content_Types].xml',
        'extension.vsixmanifest',
        'extension/package.json',
        'extension/extension.js',
        'extension/cli-args.js',
        'extension/README.md'
      ]);

      const vsixManifestText = await readZipEntryText(vsixPkg.outputPath, 'extension.vsixmanifest');
      assert.match(vsixManifestText, /Id="pixlim-vscode"/);
      assert.match(vsixManifestText, /Publisher="pixlim"/);

      const vsixContentTypesText = await readZipEntryText(vsixPkg.outputPath, '[Content_Types].xml');
      assert.match(vsixContentTypesText, /Extension="vsixmanifest"/);

      const packagedPkgJson = JSON.parse(
        await readZipEntryText(vsixPkg.outputPath, 'extension/package.json')
      );
      assert.equal(packagedPkgJson.name, 'pixlim-vscode');

      // 3. Raycast/Alfred/Shortcuts bundle
      const raycastPkg = byFile.get('pixlim-raycast-shortcuts.zip');
      assert.ok(raycastPkg, 'pixlim-raycast-shortcuts.zip must be built');
      assert.ok(raycastPkg.entries.some((name) => name === 'raycast/launcher.js'));
      assert.ok(raycastPkg.entries.some((name) => name === 'raycast/alfred-workflow.json'));
      assert.ok(raycastPkg.entries.some((name) => name === 'raycast/pixlim-optimize.sh'));
      assert.ok(raycastPkg.entries.some((name) => name === 'shortcuts/pixlim-shortcut.json'));
      assert.ok(raycastPkg.entries.every((name) => name.startsWith('raycast/') || name.startsWith('shortcuts/')));

      // 4. Desktop Tauri bundle
      const desktopPkg = byFile.get('pixlim-desktop-bundle.zip');
      assert.ok(desktopPkg, 'pixlim-desktop-bundle.zip must be built');
      assert.ok(desktopPkg.entries.includes('desktop/bundle-manifest.json'));
      assert.ok(desktopPkg.entries.includes('desktop/src-tauri/Cargo.toml'));
      assert.ok(desktopPkg.entries.includes('desktop/src-tauri/tauri.conf.json'));
      assert.ok(desktopPkg.entries.includes('desktop/src-tauri/build.rs'));
      assert.ok(desktopPkg.entries.includes('desktop/src-tauri/src/main.rs'));
      assert.ok(desktopPkg.entries.includes('desktop/context-menu.js'));
      assert.ok(desktopPkg.entries.includes('desktop/updater.js'));

      const desktopManifest = JSON.parse(
        await readZipEntryText(desktopPkg.outputPath, 'desktop/bundle-manifest.json')
      );
      assert.equal(desktopManifest.productName, 'Pixlim');
      assert.equal(desktopManifest.crateName, 'pixlim-desktop');
      assert.equal(desktopManifest.ready, true);
      assert.ok(Array.isArray(desktopManifest.files) && desktopManifest.files.length >= 7);

      // Verify raw bytes parse via pure-Node Central Directory reader too
      for (const pkg of result.packages) {
        const raw = new Uint8Array(await readFile(pkg.outputPath));
        assert.deepEqual(listZipEntryNames(raw), pkg.entries);
      }
    } finally {
      await rm(tempOut, { recursive: true, force: true });
    }
  });
});

describe('package-integrations CLI', () => {
  it('runs directly and produces all 4 verified archives in dist/packages/', async () => {
    const { stdout } = await execFileAsync(process.execPath, [SCRIPT_PATH, '--json']);
    const parsed = JSON.parse(stdout);

    assert.equal(parsed.packages.length, 4);
    const expectedFiles = [
      'dist/packages/pixlim-optimizer-wp.zip',
      'dist/packages/pixlim-vscode.vsix',
      'dist/packages/pixlim-raycast-shortcuts.zip',
      'dist/packages/pixlim-desktop-bundle.zip'
    ];

    for (const relFile of expectedFiles) {
      const entry = parsed.packages.find((pkg) => pkg.file === relFile);
      assert.ok(entry, `Expected CLI summary entry for ${relFile}`);
      const absPath = path.join(ROOT_DIR, relFile);
      const info = await stat(absPath);
      assert.equal(info.size, entry.bytes);
      const check = await verifyArchiveIntegrity(absPath);
      assert.deepEqual(check.entries, entry.entries);
    }
  });
});
