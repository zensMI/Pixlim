import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateContextMenuScript } from '../desktop/context-menu.js';
import { checkUpdateManifest } from '../desktop/updater.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

describe('Tauri desktop scaffold', () => {
  it('tauri.conf.json is valid JSON with Pixlim metadata, frontendDist, and window config', () => {
    const raw = readFileSync(resolve(rootDir, 'desktop/src-tauri/tauri.conf.json'), 'utf8');
    const conf = JSON.parse(raw);

    assert.equal(conf.productName, 'Pixlim');
    assert.equal(typeof conf.identifier, 'string');
    assert.ok(conf.identifier.length > 0, 'identifier must be non-empty');
    assert.match(conf.identifier, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i);

    assert.equal(conf.build?.frontendDist, '../../dist');
    assert.ok(Array.isArray(conf.app?.windows) && conf.app.windows.length > 0, 'app.windows must have at least one window');

    const mainWin = conf.app.windows[0];
    assert.equal(mainWin.title, 'Pixlim');
    assert.equal(typeof mainWin.width, 'number');
    assert.ok(mainWin.width > 0);
    assert.equal(typeof mainWin.height, 'number');
    assert.ok(mainWin.height > 0);
  });

  it('Cargo.toml defines pixlim-desktop package with tauri dependency', () => {
    const cargo = readFileSync(resolve(rootDir, 'desktop/src-tauri/Cargo.toml'), 'utf8');

    assert.match(cargo, /^\[package\]/m);
    assert.match(cargo, /^name\s*=\s*"pixlim-desktop"/m);
    assert.match(cargo, /^\[dependencies\]/m);
    assert.match(cargo, /^tauri\s*=/m);
  });
});

describe('OS context menu generator', () => {
  it('generates a .desktop entry for linux', () => {
    const res = generateContextMenuScript('linux', '/usr/local/bin/pixlim');
    assert.equal(res.platform, 'linux');
    assert.ok(res.filename.endsWith('.desktop'));
    assert.match(res.content, /\[Desktop Entry\]/);
    assert.match(res.content, /Exec="\/usr\/local\/bin\/pixlim" %F/);
    assert.match(res.content, /MimeType=.*image\//);
  });

  it('generates a .reg script for windows', () => {
    const res = generateContextMenuScript('windows', 'C:\\Program Files\\Pixlim\\pixlim.exe');
    assert.equal(res.platform, 'windows');
    assert.ok(res.filename.endsWith('.reg'));
    assert.match(res.content, /Windows Registry Editor Version 5\.00/);
    assert.match(res.content, /HKEY_CLASSES_ROOT/);
    assert.match(res.content, /pixlim\.exe/);
  });

  it('generates Quick Action workflow info for macos', () => {
    const res = generateContextMenuScript('macos', '/usr/local/bin/pixlim');
    assert.equal(res.platform, 'macos');
    assert.ok(res.filename.length > 0);
    assert.match(res.content, /Quick Action/i);
    assert.match(res.content, /\/usr\/local\/bin\/pixlim/);
  });

  it('rejects unsupported platforms and empty or invalid paths', () => {
    assert.throws(() => generateContextMenuScript('freebsd', '/usr/bin/pixlim'), /unsupported platform/i);
    assert.throws(() => generateContextMenuScript('', '/usr/bin/pixlim'), /unsupported platform/i);
    assert.throws(() => generateContextMenuScript(null, '/usr/bin/pixlim'), /unsupported platform/i);

    assert.throws(() => generateContextMenuScript('linux', ''), /cliPath/i);
    assert.throws(() => generateContextMenuScript('linux', '   '), /cliPath/i);
    assert.throws(() => generateContextMenuScript('windows', null), /cliPath/i);
    assert.throws(() => generateContextMenuScript('linux', '/bin/pixlim\nExec=evil'), /cliPath/i);
    assert.throws(() => generateContextMenuScript('windows', 'C:\\Pixlim"\\evil.exe'), /cliPath/i);
  });

  it('safely quotes and escapes cliPath with spaces and special characters across platforms', () => {
    const linux = generateContextMenuScript('linux', '/opt/My Pixlim/bin/pixlim $1 "v2" %s');
    assert.match(linux.content, /Exec="\/opt\/My Pixlim\/bin\/pixlim \\\$1 \\"v2\\" %%s" %F/);

    const win = generateContextMenuScript('windows', 'C:\\Program Files (x86)\\Pixlim & Co\\pixlim.exe');
    assert.match(win.content, /@="\\"C:\\\\Program Files \(x86\)\\\\Pixlim & Co\\\\pixlim\.exe\\" \\"%1\\""/);

    const mac = generateContextMenuScript('macos', "/Applications/My Pixlim's App/$(evil)/pixlim");
    const parsed = JSON.parse(mac.content);
    assert.equal(parsed.script, "'/Applications/My Pixlim'\\''s App/$(evil)/pixlim' \"$@\"");
  });
});

describe('Signed update manifest verifier', () => {
  const validSha = 'a'.repeat(64);
  const validUrl = 'https://releases.pixlim.app/v1.2.0/pixlim-desktop.tar.gz';

  it('detects newer semver updates using numeric comparison', () => {
    const res = checkUpdateManifest('1.1.0', {
      version: '1.2.0',
      url: validUrl,
      sha256: validSha,
      notes: 'Bug fixes'
    });
    assert.equal(res.updateAvailable, true);
    assert.equal(res.currentVersion, '1.1.0');
    assert.equal(res.latestVersion, '1.2.0');
    assert.equal(res.url, validUrl);
    assert.equal(res.sha256, validSha);

    // Numeric check: 1.10.0 > 1.2.0
    const minorBump = checkUpdateManifest('1.2.0', {
      version: '1.10.0',
      url: validUrl,
      sha256: validSha
    });
    assert.equal(minorBump.updateAvailable, true);
  });

  it('reports no update when current version is equal or newer', () => {
    const same = checkUpdateManifest('1.2.0', {
      version: '1.2.0',
      url: validUrl,
      sha256: validSha
    });
    assert.equal(same.updateAvailable, false);

    const older = checkUpdateManifest('1.3.0', {
      version: '1.2.9',
      url: validUrl,
      sha256: validSha
    });
    assert.equal(older.updateAvailable, false);
  });

  it('rejects non-HTTPS download URLs', () => {
    for (const badUrl of [
      'http://releases.pixlim.app/pixlim.tar.gz',
      'javascript:alert(1)',
      'file:///tmp/pixlim.tar.gz',
      'ftp://releases.pixlim.app/pixlim.tar.gz',
      'not-a-url',
      ''
    ]) {
      assert.throws(
        () => checkUpdateManifest('1.0.0', { version: '1.1.0', url: badUrl, sha256: validSha }),
        /https/i,
        `Expected rejection for URL: ${badUrl}`
      );
    }
  });

  it('rejects invalid SHA-256 hex digests', () => {
    for (const badSha of ['abc', 'z'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), '', null]) {
      assert.throws(
        () => checkUpdateManifest('1.0.0', { version: '1.1.0', url: validUrl, sha256: badSha }),
        /sha-?256/i,
        `Expected rejection for sha256: ${String(badSha)}`
      );
    }
  });

  it('rejects invalid semver versions or malformed manifests', () => {
    assert.throws(() => checkUpdateManifest('bad', { version: '1.1.0', url: validUrl, sha256: validSha }), /semver|version/i);
    assert.throws(() => checkUpdateManifest('1.0.0', { version: '1.1', url: validUrl, sha256: validSha }), /semver|version/i);
    assert.throws(() => checkUpdateManifest('1.0.0', null), /manifest/i);
  });
});
