import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import {
  PRESETS,
  parseArgs,
  parseTargetSize,
  normalizeFormat,
  resolvePreset,
  loadConfig,
  resolveOptions,
  buildOutputPath,
  collectImageFiles,
  compressBufferToTarget,
  compressFile,
  watchInputs,
  runCli
} from '../cli/pixlim-cli.js';

import {
  CONTEXT_MENU_ID,
  CONTEXT_MENU_TITLE,
  buildPixlimUrl,
  registerContextMenu,
  handleContextMenuClick
} from '../extension/background.js';

import { PixlimCompressor, escapeHtml } from '../integrations/web-component/pixlim-compressor.js';
import { rewriteMarkdownLinks, optimizeObsidianVault } from '../integrations/obsidian/optimize-vault-images.mjs';
import { buildPictureMarkup, generateResponsiveAssets } from '../integrations/astro/optimize-assets.mjs';

const execFileAsync = promisify(execFile);

describe('pixlim-cli argument & target parsing', () => {
  it('parses flags and positional paths', () => {
    const { inputs, flags } = parseArgs([
      './fotos',
      '--target', '300kb',
      '--format=webp',
      '--recursive',
      '--watch',
      '--preset', 'ecommerce'
    ]);
    assert.deepEqual(inputs, ['./fotos']);
    assert.equal(flags.target, '300kb');
    assert.equal(flags.format, 'webp');
    assert.equal(flags.recursive, true);
    assert.equal(flags.watch, true);
    assert.equal(flags.preset, 'ecommerce');
  });

  it('parses target size strings accurately', () => {
    assert.equal(parseTargetSize('300kb'), 307200);
    assert.equal(parseTargetSize('1.5MB'), Math.round(1.5 * 1024 * 1024));
    assert.equal(parseTargetSize('512b'), 512);
    assert.equal(parseTargetSize(null), null);
    assert.throws(() => parseTargetSize('invalid'), /Invalid target size/);
  });

  it('normalizes formats and resolves presets', () => {
    assert.equal(normalizeFormat('jpg'), 'jpeg');
    assert.equal(normalizeFormat('AVIF'), 'avif');
    assert.throws(() => normalizeFormat('tga'), /Unsupported format/);

    const webPreset = resolvePreset('web');
    assert.equal(webPreset.format, PRESETS.web.format);
    assert.equal(webPreset.target, '300kb');
    assert.throws(() => resolvePreset('unknown'), /Unknown preset/);
  });
});

describe('pixlim-cli config, discovery & compression', () => {
  it('loads .pixlimrc.json and lets CLI flags override config & preset', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixlim-rc-'));
    try {
      await fs.writeFile(
        path.join(tmpDir, '.pixlimrc.json'),
        JSON.stringify({ preset: 'ecommerce', format: 'jpeg', target: '250kb', recursive: true })
      );

      const rc = await loadConfig({ searchDirs: [tmpDir] });
      assert.equal(rc.data.preset, 'ecommerce');

      const opts = resolveOptions({ format: 'avif', target: '100kb' }, rc.data);
      assert.equal(opts.format, 'avif');
      assert.equal(opts.targetBytes, 102400);
      assert.equal(opts.recursive, true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('collects image files recursively and skips already-optimized suffix', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixlim-walk-'));
    const subDir = path.join(tmpDir, 'sub');
    try {
      await fs.mkdir(subDir, { recursive: true });
      await fs.writeFile(path.join(tmpDir, 'a.jpg'), 'fake');
      await fs.writeFile(path.join(tmpDir, 'a-otimizada.webp'), 'fake');
      await fs.writeFile(path.join(subDir, 'b.png'), 'fake');
      await fs.writeFile(path.join(subDir, 'notes.txt'), 'ignore');

      const nonRecursive = await collectImageFiles([tmpDir], { recursive: false });
      assert.equal(nonRecursive.length, 1);

      const recursive = await collectImageFiles([tmpDir], { recursive: true });
      assert.equal(recursive.length, 2);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('converges on targetBytes using pluggable adapter binary search', async () => {
    const mockAdapter = {
      name: 'mock-sharp',
      async encode(_buf, { quality, format }) {
        const size = quality * 1000;
        return { buffer: Buffer.alloc(size, 1), width: 800, height: 600, format };
      }
    };

    const input = Buffer.alloc(120000, 9);
    const res = await compressBufferToTarget(
      input,
      { targetBytes: 50000, format: 'webp', quality: 82 },
      mockAdapter
    );
    assert.ok(res.buffer.length <= 50000);
    assert.equal(res.quality, 50);
  });

  it('compresses file via runCli with --json output', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixlim-cli-'));
    try {
      const imgPath = path.join(tmpDir, 'hero.png');
      await fs.writeFile(imgPath, Buffer.alloc(4096, 7));

      let out = '';
      const stdout = { write: (chunk) => { out += chunk; } };
      const mockAdapter = {
        name: 'mock-sharp',
        async encode(buf, { format }) {
          return { buffer: buf.subarray(0, 1024), width: 100, height: 100, format };
        }
      };

      const res = await runCli([tmpDir, '--format', 'webp', '--json'], { stdout, adapter: mockAdapter });
      assert.equal(res.exitCode, 0);
      assert.equal(res.results.length, 1);

      const parsed = JSON.parse(out);
      assert.equal(parsed.adapter, 'mock-sharp');
      assert.equal(parsed.count, 1);
      assert.equal(parsed.results[0].outputBytes, 1024);

      const expectedOut = buildOutputPath(imgPath, resolveOptions({ format: 'webp' }));
      const stat = await fs.stat(expectedOut);
      assert.equal(stat.size, 1024);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('sets up and closes watchInputs cleanly', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pixlim-watch-'));
    try {
      const mockAdapter = {
        name: 'mock-sharp',
        async encode(buf, { format }) {
          return { buffer: buf, width: 10, height: 10, format };
        }
      };
      const handle = watchInputs([tmpDir], resolveOptions({ format: 'webp' }), mockAdapter, { debounceMs: 50 });
      assert.equal(typeof handle.close, 'function');
      handle.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('chrome/edge MV3 extension', () => {
  it('has valid Manifest V3 configuration', async () => {
    const raw = await fs.readFile(path.resolve('extension/manifest.json'), 'utf8');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.permissions.includes('contextMenus'));
    assert.equal(manifest.background.service_worker, 'background.js');
  });

  it('registers "Otimizar com Pixlim" context menu and handles clicks', async () => {
    const created = [];
    const openedTabs = [];
    const fakeChrome = {
      contextMenus: {
        removeAll: (cb) => cb(),
        create: (opts) => created.push(opts)
      },
      storage: {
        sync: {
          get: (defaults, cb) => cb({ ...defaults, format: 'avif', target: '200kb' })
        }
      },
      tabs: {
        create: (opts) => openedTabs.push(opts)
      }
    };

    registerContextMenu(fakeChrome);
    assert.equal(created.length, 1);
    assert.equal(created[0].id, CONTEXT_MENU_ID);
    assert.equal(created[0].title, CONTEXT_MENU_TITLE);
    assert.deepEqual(created[0].contexts, ['image']);

    const url = await handleContextMenuClick(
      { menuItemId: CONTEXT_MENU_ID, srcUrl: 'https://example.com/photo.jpg' },
      null,
      fakeChrome
    );
    assert.ok(url.includes('format=avif'));
    assert.ok(url.includes('target=200kb'));
    assert.equal(openedTabs.length, 1);
    assert.equal(buildPixlimUrl('https://a.test/x.png').includes('image='), true);
  });
});

describe('integrations', () => {
  it('includes valid GitHub Action, Dockerfile, and pre-commit hook', async () => {
    const gha = await fs.readFile(path.resolve('integrations/github-action/pixlim-compress.yml'), 'utf8');
    assert.match(gha, /pull_request:/);
    assert.match(gha, /cli\/pixlim-cli\.js/);

    const dockerfile = await fs.readFile(path.resolve('integrations/docker/Dockerfile'), 'utf8');
    assert.match(dockerfile, /^FROM nginx:alpine/m);

    const preCommit = await fs.readFile(path.resolve('integrations/hooks/pre-commit'), 'utf8');
    assert.match(preCommit, /--format original/);
    await execFileAsync('bash', ['-n', path.resolve('integrations/hooks/pre-commit')]);
  });

  it('exposes <pixlim-compressor> Web Component class with escaped attributes', () => {
    assert.ok(PixlimCompressor.observedAttributes.includes('target'));
    assert.ok(PixlimCompressor.observedAttributes.includes('format'));
    assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');

    const instance = new PixlimCompressor();
    assert.equal(instance.config.format, 'image/webp');

    const fakeShadow = { innerHTML: '', querySelector: () => null };
    instance.shadowRoot = fakeShadow;
    instance.getAttribute = (k) => (k === 'label' ? '<script>alert(1)</script>' : null);
    instance.render();
    assert.equal(fakeShadow.innerHTML.includes('<script>'), false);
    assert.equal(fakeShadow.innerHTML.includes('&lt;script&gt;'), true);
  });

  it('runs Obsidian and Astro helper scripts cleanly', async () => {
    assert.equal(
      rewriteMarkdownLinks('Veja ![[foto.png]] aqui', { 'foto.png': 'foto-otimizada.webp' }),
      'Veja ![[foto-otimizada.webp]] aqui'
    );

    const tmpVault = await fs.mkdtemp(path.join(os.tmpdir(), 'pixlim-obs-'));
    const attachDir = path.join(tmpVault, 'Attachments');
    const astroIn = path.join(tmpVault, 'astro-in');
    const astroOut = path.join(tmpVault, 'astro-out');
    try {
      await fs.mkdir(attachDir, { recursive: true });
      await fs.mkdir(astroIn, { recursive: true });
      await fs.writeFile(path.join(attachDir, 'diag.png'), Buffer.alloc(512, 3));
      await fs.writeFile(path.join(astroIn, 'hero.jpg'), Buffer.alloc(512, 5));
      await fs.writeFile(path.join(tmpVault, 'Nota.md'), '![[diag.png]]');

      const mockAdapter = {
        name: 'mock',
        async encode(buf, { format }) {
          return { buffer: buf.subarray(0, 256), width: 400, height: 300, format };
        }
      };

      const obsRes = await optimizeObsidianVault({ vaultDir: tmpVault, adapter: mockAdapter });
      assert.equal(obsRes.results.length, 1);
      assert.equal(obsRes.updatedNotes, 1);

      const astroRes = await generateResponsiveAssets({
        inputDir: astroIn,
        outputDir: astroOut,
        widths: [400, 800],
        formats: ['webp'],
        adapter: mockAdapter
      });
      assert.equal(astroRes.manifest.length, 1);
      assert.equal(astroRes.manifest[0].variants.length, 2);
      assert.match(buildPictureMarkup('hero', astroRes.manifest[0].variants, '/hero-800w.webp'), /<picture>/);
    } finally {
      await fs.rm(tmpVault, { recursive: true, force: true });
    }
  });
});
