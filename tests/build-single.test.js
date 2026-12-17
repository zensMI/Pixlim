import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  inlineStylesheets,
  inlineModuleBundle,
  bundleRelativeModules,
  buildPortableHtml
} from '../scripts/build-single.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.resolve(ROOT_DIR, 'scripts/build-single.mjs');

describe('inlineStylesheets', () => {
  it('replaces local stylesheet link tags with inline style blocks', () => {
    const html = [
      '<!DOCTYPE html>',
      '<html><head>',
      '<link rel="stylesheet" href="./src/styles.css" />',
      '</head><body></body></html>'
    ].join('\n');

    const files = {
      './src/styles.css': 'body { color: #fff; background: #000; }'
    };

    const result = inlineStylesheets(html, (href) => {
      assert.equal(href, './src/styles.css');
      return files[href];
    });

    assert.ok(!result.includes('<link rel="stylesheet"'));
    assert.ok(result.includes('<style>'));
    assert.ok(result.includes('body { color: #fff; background: #000; }'));
    assert.ok(result.includes('</style>'));
  });

  it('handles attributes in any order, multiple stylesheets, and $-patterns safely', () => {
    const html = [
      '<head>',
      '<link href="a.css" rel="stylesheet">',
      '<link rel=\'stylesheet\' href=\'b.css\'>',
      '<link rel="stylesheet" href="https://cdn.example.com/ext.css">',
      '</head>'
    ].join('\n');

    const result = inlineStylesheets(html, (href) => {
      if (href === 'a.css') return '.a { content: "$& $1"; }';
      if (href === 'b.css') return '.b { margin: 0; }';
      throw new Error(`Unexpected href: ${href}`);
    });

    assert.ok(result.includes('.a { content: "$& $1"; }'));
    assert.ok(result.includes('.b { margin: 0; }'));
    assert.ok(result.includes('https://cdn.example.com/ext.css'));
  });
});

describe('inlineModuleBundle', () => {
  it('replaces external module script with inline module script', () => {
    const html = '<html><body><script type="module" src="./src/main.js"></script></body></html>';
    const entryCode = 'const app = "pixlim";\nconsole.log(app);';

    const result = inlineModuleBundle(html, entryCode);

    assert.ok(!result.includes('src="./src/main.js"'));
    assert.ok(result.includes('<script type="module">'));
    assert.ok(result.includes('const app = "pixlim";'));
    assert.ok(result.includes('</script>'));
  });

  it('strips external service worker registration for file:// portability', () => {
    const html = '<html><body><script type="module" src="./src/main.js"></script></body></html>';
    const entryCode = [
      'const ready = true;',
      "if ('serviceWorker' in navigator) {",
      "  window.addEventListener('load', () => {",
      "    navigator.serviceWorker.register('./sw.js').catch(() => {",
      '      // Ignore SW registration failure',
      '    });',
      '  });',
      '}',
      'export { ready };'
    ].join('\n');

    const result = inlineModuleBundle(html, entryCode);

    assert.ok(result.includes('const ready = true;'));
    assert.ok(result.includes('export { ready };'));
    assert.ok(!result.includes('navigator.serviceWorker.register'));
    assert.ok(!result.includes('./sw.js'));
  });

  it('strips single-line service worker registration and escapes closing script tags', () => {
    const html = '<html><body><script type="module" src="./src/embed.js"></script></body></html>';
    const entryCode = [
      'const tpl = "<script>x</script>";',
      "if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});",
      'const end = "$&";'
    ].join('\n');

    const result = inlineModuleBundle(html, entryCode);

    assert.ok(!result.includes('navigator.serviceWorker.register'));
    assert.ok(!result.includes('"<script>x</script>"'));
    assert.ok(result.includes('<\\/script>'));
    assert.ok(result.includes('const end = "$&";'));
  });
});

describe('buildPortableHtml', () => {
  it('produces self-contained HTML with DOCTYPE, inlined CSS, inlined JS, and pixlim-portable meta tag', () => {
    const html = [
      '<!DOCTYPE html>',
      '<html lang="pt-BR">',
      '  <head>',
      '    <meta charset="UTF-8" />',
      '    <title>Pixlim</title>',
      '    <link rel="manifest" href="./manifest.json" />',
      '    <link rel="stylesheet" href="./src/styles.css" />',
      '  </head>',
      '  <body>',
      '    <main>Pixlim</main>',
      '    <script type="module" src="./src/main.js"></script>',
      '  </body>',
      '</html>'
    ].join('\n');

    const css = 'body { font-family: sans-serif; }';
    const js = [
      'const version = "1.1.0";',
      "if ('serviceWorker' in navigator) {",
      "  navigator.serviceWorker.register('./sw.js').catch(() => {});",
      '}'
    ].join('\n');

    const output = buildPortableHtml({ html, css, js });

    assert.ok(output.startsWith('<!DOCTYPE html>'));
    assert.ok(output.includes('<meta name="pixlim-portable"'));
    assert.ok(output.includes('<style>'));
    assert.ok(output.includes(css));
    assert.ok(output.includes('<script type="module">'));
    assert.ok(output.includes('const version = "1.1.0";'));
    assert.ok(!output.includes('navigator.serviceWorker.register'));
    assert.ok(!output.includes('href="./src/styles.css"'));
    assert.ok(!output.includes('src="./src/main.js"'));
    assert.ok(!output.includes('rel="manifest"'));
  });
});

describe('bundleRelativeModules', () => {
  it('bundles static and dynamic relative ES imports into a self-contained module registry', async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), 'pixlim-bundle-'));
    try {
      await writeFile(
        path.join(tempDir, 'leaf.js'),
        'export const factor = 2;\nexport default function mul(n) { return n * factor; }\n',
        'utf8'
      );
      await writeFile(
        path.join(tempDir, 'mid.js'),
        'import mul, { factor } from "./leaf.js";\nexport { factor };\nexport function compute(x) { return mul(x) + 1; }\n',
        'utf8'
      );
      await writeFile(
        path.join(tempDir, 'entry.js'),
        'import { compute } from "./mid.js";\nconst dyn = await import("./leaf.js");\nglobalThis.__pixlimBundleTest = compute(5) + dyn.factor;\n',
        'utf8'
      );

      const bundled = await bundleRelativeModules(path.join(tempDir, 'entry.js'), tempDir);
      assert.ok(bundled.includes('__pixlimModules'));
      assert.ok(bundled.includes('"entry.js"'));
      assert.ok(bundled.includes('"mid.js"'));
      assert.ok(bundled.includes('"leaf.js"'));
      assert.ok(!/^\s*import\s+[^;]*?['"]\.\.?\//m.test(bundled));

      const runner = new Function(`return (async () => {\n${bundled}\n})();`);
      await runner();
      assert.equal(globalThis.__pixlimBundleTest, 13);
    } finally {
      delete globalThis.__pixlimBundleTest;
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('build-single CLI', () => {
  it('writes a portable single-file HTML build when invoked directly', async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), 'pixlim-single-'));
    const outPath = path.join(tempDir, 'pixlim-single.html');

    try {
      const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, '--out', outPath], {
        cwd: ROOT_DIR
      });

      const generated = await readFile(outPath, 'utf8');
      assert.ok(stdout.includes('pixlim-single.html'));
      assert.ok(generated.startsWith('<!DOCTYPE html>'));
      assert.ok(generated.includes('<meta name="pixlim-portable"'));
      assert.ok(generated.includes('<style>'));
      assert.ok(generated.includes('<script type="module">'));
      assert.ok(!generated.includes('href="./src/styles.css"'));
      assert.ok(!generated.includes('src="./src/main.js"'));
      assert.ok(!generated.includes("navigator.serviceWorker.register('./sw.js')"));
      assert.ok(generated.includes('__pixlimModules'));
      assert.ok(generated.includes('"src/main.js"'));
      assert.ok(generated.includes('"src/core/converter.js"'));

      const scriptMatch = generated.match(/<script type="module">\n([\s\S]*)\n<\/script>/);
      assert.ok(scriptMatch, 'must contain inline module script');
      assert.ok(!/^\s*import\s+[^;]*?from\s+['"]\.\.?\//m.test(scriptMatch[1]), 'must have no unresolved relative static imports');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
