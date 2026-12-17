import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const THIRTEEN_MODULES = [
  'src/ai/plate-detect.js',
  'src/ai/colorize.js',
  'src/ai/night-denoise.js',
  'src/ai/face-restore.js',
  'src/ai/inpaint.js',
  'src/ai/ocr-translate.js',
  'src/ui/ux-pro.js',
  'src/ui/a11y-tools.js',
  'src/ui/i18n-packs.js',
  'src/core/plugin-hooks.js',
  'src/core/whitelabel.js',
  'src/core/ecosystem-tools.js',
  'src/core/pwa-perf.js'
];

function extractHtmlIds(html) {
  const ids = [];
  const re = /\bid\s*=\s*"([^"]+)"/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    ids.push(match[1]);
  }
  return ids;
}

describe('UI wiring (index.html + src/main.js)', () => {
  it('exposes all required AI Local, UX Pro, A11y, i18n, Ecosystem and PWA controls in index.html without duplicate IDs', async () => {
    const html = await readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const ids = extractHtmlIds(html);
    const seen = new Set();
    const duplicates = [];
    for (const id of ids) {
      if (seen.has(id)) duplicates.push(id);
      seen.add(id);
    }
    assert.deepEqual(duplicates, [], `Duplicate IDs in index.html: ${duplicates.join(', ')}`);

    const requiredIds = [
      // UX Pro, A11y & i18n header & panel
      'theme-mode',
      'locale-select',
      'a11y-contrast-toggle',
      'ux-zen-toggle',
      'quick-actions-btn',
      'aria-announcer',
      'ux-pro-panel',
      'ux-sample-select',
      'ux-sample-load',
      'ux-dropgo-toggle',
      'ux-view-toggle',
      'ux-export-backup',
      'ux-import-backup',
      'ux-compare-config',
      'ux-config-diff-status',
      'ux-tips-list',
      'a11y-voice-input',
      'a11y-voice-run',
      'a11y-voice-mic',
      'a11y-palette-select',
      'a11y-palette-preview',
      'a11y-status',
      'a11y-privacy-box',
      'a11y-glossary-list',
      'ux-command-dialog',
      'ux-command-search',
      'ux-command-list',
      'ux-command-close',
      'quality-traffic-light',
      'contextual-hint',
      'copy-output-btn',
      'share-output-btn',
      'batch-duplicate',
      'batch-move-up',
      'batch-move-down',
      // OCR translation
      'ocr-translate-to',
      'ocr-translate-btn',
      'ocr-translate-status',
      // AI Local Avançada
      'ai-local-panel',
      'ai-plate-mode',
      'ai-plate-strength',
      'ai-plate-detect-btn',
      'ai-plate-blur-btn',
      'ai-colorize-preset',
      'ai-colorize-strength',
      'ai-colorize-btn',
      'ai-denoise-strength',
      'ai-denoise-estimate-btn',
      'ai-denoise-btn',
      'ai-face-x',
      'ai-face-y',
      'ai-face-w',
      'ai-face-h',
      'ai-face-strength',
      'ai-face-restore-btn',
      'ai-inpaint-x',
      'ai-inpaint-y',
      'ai-inpaint-w',
      'ai-inpaint-h',
      'ai-inpaint-iterations',
      'ai-inpaint-btn',
      'ai-local-reset-btn',
      'ai-local-status',
      // Ecosystem, White-label, Plugin Hooks & PWA Perf
      'ecosystem-panel',
      'pwa-diagnostics-btn',
      'pwa-compact-history-btn',
      'pwa-diagnostics-output',
      'eco-benchmark-btn',
      'eco-transfers-input',
      'eco-sustainability-btn',
      'eco-sustainability-export',
      'eco-benchmark-output',
      'eco-sustainability-output',
      'ecosystem-plugins-list',
      'plugin-test-hook-btn',
      'plugin-hooks-status',
      'whitelabel-config-input',
      'whitelabel-apply-btn',
      'whitelabel-reset-btn',
      'whitelabel-status'
    ];

    for (const id of requiredIds) {
      assert.ok(seen.has(id), `Missing control #${id} in index.html`);
    }
  });

  it('wires all 13 new modules with valid exported symbols and valid DOM IDs in src/main.js', async () => {
    const html = await readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const htmlIds = new Set(extractHtmlIds(html));
    const mainJs = await readFile(path.join(ROOT_DIR, 'src/main.js'), 'utf8');

    for (const modPath of THIRTEEN_MODULES) {
      const relImport = `./${modPath.replace(/^src\//, '')}`;
      const importRe = new RegExp(`import\\s*\\{([^}]+)\\}\\s*from\\s*['"]${relImport.replace('.', '\\.')}['"]`);
      const match = importRe.exec(mainJs);
      assert.ok(match, `src/main.js must import from ${relImport}`);

      const mod = await import(`../${modPath}`);
      const importedNames = match[1]
        .split(',')
        .map((part) => part.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      assert.ok(importedNames.length > 0, `Expected named imports from ${relImport}`);

      for (const symbol of importedNames) {
        assert.ok(Object.hasOwn(mod, symbol), `${modPath} does not export "${symbol}"`);
        const usageCount = mainJs.split(symbol).length - 1;
        assert.ok(usageCount >= 2, `Imported symbol "${symbol}" from ${relImport} appears unused in src/main.js`);
      }
    }

    // Verify all static document.getElementById('...') calls in src/main.js match an existing ID in index.html
    const getByIdRe = /document\.getElementById\(\s*['"]([a-zA-Z0-9_-]+)['"]\s*\)/g;
    let idMatch;
    while ((idMatch = getByIdRe.exec(mainJs)) !== null) {
      assert.ok(htmlIds.has(idMatch[1]), `src/main.js references unknown DOM id "${idMatch[1]}"`);
    }
  });

  it('supports end-to-end offline execution across wired AI, UX/A11y/i18n, and Ecosystem/PWA helpers', async () => {
    const [
      { blurLicensePlates },
      { colorizeGrayscale },
      { denoiseNightPhoto },
      { restoreFaceRegion },
      { inpaintRegion },
      { detectLanguage, translateOcrText },
      { evaluateQualityTrafficLight, createUxModeState, exportUserBackup, importUserBackup },
      { parseVoiceCommand, mapToColorblindPalette },
      { buildThemeTokens, translateKey, isRtlLocale },
      { createPluginRegistry },
      { parseWhitelabelConfig, applyWhitelabelVars },
      { runCodecBenchmark, calculateSustainabilityMetrics, buildComparisonGallery },
      { detectBrowserCapabilities, createPerfTelemetry, evaluateMemoryWatchdog }
    ] = await Promise.all(THIRTEEN_MODULES.map((m) => import(`../${m}`)));

    // 1. Plugin hooks + perf telemetry + AI image pipeline
    const telemetry = createPerfTelemetry();
    const registry = createPluginRegistry({ isolateErrors: true });
    let hookSeen = false;
    registry.register({
      name: 'wiring-test',
      hooks: {
        beforeEncode(opts) {
          hookSeen = true;
          return opts;
        }
      }
    });
    await registry.runHook('beforeEncode', { quality: 0.8 });
    assert.equal(hookSeen, true);

    const w = 16;
    const h = 16;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 120;
      data[i * 4 + 1] = 120;
      data[i * 4 + 2] = 120;
      data[i * 4 + 3] = 255;
    }
    const img = { width: w, height: h, data };
    const plateRes = blurLicensePlates(img, { mode: 'pixelate' });
    const colorized = colorizeGrayscale(plateRes.imageData, { preset: 'natural', strength: 0.8 });
    const denoised = denoiseNightPhoto(colorized, { strength: 0.5 });
    const restored = restoreFaceRegion(denoised, { x: 2, y: 2, width: 8, height: 8 }, { strength: 0.5 });
    const mask = new Uint8Array(w * h);
    mask[5 * w + 5] = 1;
    const inpainted = inpaintRegion(restored, mask, { iterations: 20 });
    assert.equal(inpainted.data.length, w * h * 4);

    assert.equal(detectLanguage('Bom dia, obrigado!'), 'pt');
    assert.equal(translateOcrText('Good morning', { from: 'en', to: 'pt' }), 'Bom dia');

    // 2. UX Pro, A11y & i18n
    const ux = createUxModeState({ zenMode: true });
    assert.equal(ux.zenMode, true);
    assert.equal(evaluateQualityTrafficLight(0.85, 'image/webp'), 'excellent');
    const restoredBackup = importUserBackup(exportUserBackup({ ux }));
    assert.equal(restoredBackup.ux.zenMode, true);
    assert.equal(parseVoiceCommand('Comprimir'), 'compress');
    assert.equal(mapToColorblindPalette(0.5, 'viridis').length, 3);
    assert.equal(buildThemeTokens('oled')['--bg'], '#000000');
    assert.equal(isRtlLocale('ar'), true);
    assert.ok(translateKey('en', 'action.compress').length > 0);

    // 3. Whitelabel, Ecosystem & PWA Perf
    const wl = parseWhitelabelConfig({ brandName: 'Pixlim Test', tokens: { '--accent': '#38bdf8' } });
    const cssApplied = applyWhitelabelVars(wl, null);
    assert.equal(cssApplied.vars['--accent'], '#38bdf8');
    const caps = detectBrowserCapabilities({ WebAssembly: {} });
    assert.equal(caps.mode, 'wasm');
    telemetry.record({ stage: 'encode', durationMs: 10, bytes: 1024 });
    assert.equal(telemetry.getSummary().count, 1);
    assert.equal(evaluateMemoryWatchdog({ usedMB: 50, limitMB: 1024 }).status, 'healthy');

    const bench = await runCodecBenchmark([{ id: 's1', name: 'Sample', format: 'webp', inputBytes: 1000 }], () => 400);
    assert.equal(buildComparisonGallery(bench.results).codecs[0], 'webp');
    assert.ok(calculateSustainabilityMetrics(600, { transferCount: 100 }).co2SavedGrams > 0);
  });
});
