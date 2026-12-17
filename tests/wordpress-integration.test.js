import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WP_DIR = path.join(ROOT, 'integrations', 'wordpress');
const PHP_PATH = path.join(WP_DIR, 'pixlim-optimizer.php');
const GHOST_PATH = path.join(WP_DIR, 'ghost-adapter.js');

describe('WordPress plugin (pixlim-optimizer.php)', () => {
  let php;
  it('exists and is readable', async () => {
    php = await fs.readFile(PHP_PATH, 'utf8');
    assert.ok(php.startsWith('<?php'));
  });

  it('has a valid WordPress plugin header', async () => {
    php = await fs.readFile(PHP_PATH, 'utf8');
    const header = php.slice(0, php.indexOf('*/'));
    assert.match(header, /^\s*\*\s*Plugin Name:\s*\S.*$/m);
    assert.match(header, /^\s*\*\s*Version:\s*\d+\.\d+\.\d+\s*$/m);
    assert.match(header, /^\s*\*\s*License:\s*\S.*$/m);
  });

  it('hooks wp_handle_upload via add_filter', async () => {
    php = await fs.readFile(PHP_PATH, 'utf8');
    assert.match(php, /add_filter\(\s*'wp_handle_upload'\s*,/);
  });

  it('blocks direct access and escapes every shell argument', async () => {
    php = await fs.readFile(PHP_PATH, 'utf8');
    assert.match(php, /defined\(\s*'ABSPATH'\s*\)/);
    assert.match(php, /escapeshellarg\(/);
    assert.match(php, /'--'/, 'file path must follow a -- separator');
    assert.doesNotMatch(php, /\b(shell_exec|passthru|system|popen|proc_open)\s*\(/);
    assert.doesNotMatch(php, /\bexec\(\s*["'][^)]*\$/, 'no interpolated command strings');
    assert.doesNotMatch(php, /`/, 'no backtick execution');
  });

  it('passes a valid PHP lint when php is available', async (t) => {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync('php', ['-l', PHP_PATH], { encoding: 'utf8' });
    if (r.error) return t.skip('php not installed');
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });
});

describe('Ghost adapter (ghost-adapter.js)', () => {
  const load = () => import(pathToFileURL(GHOST_PATH).href);

  it('exports createGhostImageOptimizer', async () => {
    const mod = await load();
    assert.equal(typeof mod.createGhostImageOptimizer, 'function');
  });

  it('rejects invalid options', async () => {
    const { createGhostImageOptimizer } = await load();
    assert.throws(() => createGhostImageOptimizer({ format: 'bmpx' }), /format/i);
    assert.throws(() => createGhostImageOptimizer({ quality: 0 }), /quality/i);
    assert.throws(() => createGhostImageOptimizer({ quality: 101 }), /quality/i);
    assert.throws(() => createGhostImageOptimizer({ execFile: 'nope' }), /execFile/);
  });

  it('builds safe execFile args for pixlim-cli.js', async () => {
    const { createGhostImageOptimizer } = await load();
    const calls = [];
    const opt = createGhostImageOptimizer({
      cliPath: '/opt/pixlim/cli/pixlim-cli.js',
      nodePath: '/usr/bin/node',
      quality: 80,
      format: 'jpg',
      execFile: (file, args, o, cb) => { calls.push({ file, args, o }); cb(null, '', ''); }
    });
    const file = '/var/lib/ghost/content/images/--evil; rm -rf $(x).jpg';
    const res = await opt.optimize({ path: file, mimeType: 'image/jpeg' });
    assert.equal(res.skipped, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].file, '/usr/bin/node');
    assert.deepEqual(calls[0].args, [
      '/opt/pixlim/cli/pixlim-cli.js',
      '--format', 'jpeg',
      '--quality', '80',
      '--overwrite',
      '--',
      file
    ]);
    assert.notEqual(calls[0].o?.shell, true);
  });

  it('buildArgs exposes the same argument vector', async () => {
    const { createGhostImageOptimizer } = await load();
    const opt = createGhostImageOptimizer({ cliPath: 'cli.js', execFile: () => {} });
    assert.deepEqual(opt.buildArgs('/a/b.png'), [
      'cli.js', '--format', 'original', '--quality', '82', '--overwrite', '--', '/a/b.png'
    ]);
  });

  it('skips non-image uploads and unsupported extensions without executing', async () => {
    const { createGhostImageOptimizer } = await load();
    let n = 0;
    const opt = createGhostImageOptimizer({ execFile: () => { n++; } });
    for (const input of [
      { path: '/x/doc.pdf', mimeType: 'application/pdf' },
      { path: '/x/clip.mp4', mimeType: 'video/mp4' },
      { path: '/x/logo.svg', mimeType: 'image/svg+xml' },
      { path: '/x/fake.jpg', mimeType: 'text/html' },
      { path: '/x/pic.exe', mimeType: 'image/png' },
      { path: '', mimeType: 'image/png' },
      {}
    ]) {
      const res = await opt.optimize(input);
      assert.equal(res.skipped, true, JSON.stringify(input));
      assert.ok(res.reason);
    }
    assert.equal(n, 0);
  });

  it('reports CLI failures as rejected promises', async () => {
    const { createGhostImageOptimizer } = await load();
    const opt = createGhostImageOptimizer({
      execFile: (f, a, o, cb) => cb(new Error('boom'))
    });
    await assert.rejects(opt.optimize({ path: '/x/a.webp', mimeType: 'image/webp' }), /boom/);
  });

  it('isSupportedImage checks mime and extension together', async () => {
    const { createGhostImageOptimizer } = await load();
    const opt = createGhostImageOptimizer({ execFile: () => {} });
    assert.equal(opt.isSupportedImage('/a/b.JPG', 'image/jpeg'), true);
    assert.equal(opt.isSupportedImage('/a/b.png', 'image/jpeg'), true);
    assert.equal(opt.isSupportedImage('/a/b.svg', 'image/svg+xml'), false);
    assert.equal(opt.isSupportedImage('/a/b.jpg', 'application/pdf'), false);
  });
});
