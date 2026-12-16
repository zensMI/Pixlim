import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { generateImageMap } from '../src/devtools/markup-generators.js';
import { projectJob, readQueryConfig } from '../src/core/project-settings.js';

import {
  PLATFORM_PRESETS,
  PRESET_CATEGORIES,
  getBuiltInPreset,
  listBuiltInPresets,
  createCustomPresetManager,
  resolvePreset,
  listAllPresets
} from '../src/presets/index.js';

import {
  generateSrcset,
  generatePictureTag,
  generateReactNextSnippet,
  generateAstroSnippet,
  generateCssImageSet,
  generateOpenGraphTags,
  generateFaviconManifestAndLinks,
  generateSvgPlaceholder,
  packMaxRects,
  generateSpritesheetCss,
  generateSpritesheetJson,
  sliceSpritesheetGrid,
  composeSpritesheetRgba,
  imageDataToAscii,
  imageDataToBraille,
  imageDataToCHeader,
  imageDataToPixelJson,
  validatePerformanceBudget,
  simulateLcpImpact,
  convertSvgToJsx,
  convertSvgToVue,
  encodeBase64,
  decodeBase64,
  estimateCompressionSizes,
  loadPixlimConfig,
  serializePixlimConfig,
  parseHeadlessQueryParams
} from '../src/devtools/index.js';

import {
  slugifyText,
  formatRenameToken,
  renameBatchItems,
  normalizeRelativePath,
  preserveFolderStructure,
  computeBatchTotalTarget,
  splitIntoMultipartZips,
  isFileSystemAccessSupported,
  isOpfsSupported,
  writeFilesToDirectory,
  createDirectoryWatcher,
  createOpfsScratchStore,
  validateWorkflow,
  exportWorkflowJson,
  importWorkflowJson,
  deduplicateBatchByHash,
  sortBatchItems,
  filterBatchItems,
  exportBatchSummaryCsv,
  exportBatchSummaryJson,
  createBatchWorkflowRunner
} from '../src/batch/index.js';

/** In-memory mock of FileSystemDirectoryHandle / FileSystemFileHandle for FS Access & OPFS tests */
function createMockDirectoryHandle(name = 'root') {
  const dirs = new Map();
  const files = new Map();

  return {
    kind: 'directory',
    name,
    async getDirectoryHandle(childName, { create = false } = {}) {
      if (!dirs.has(childName)) {
        if (!create) throw new Error(`Dir not found: ${childName}`);
        dirs.set(childName, createMockDirectoryHandle(childName));
      }
      return dirs.get(childName);
    },
    async getFileHandle(fileName, { create = false } = {}) {
      if (!files.has(fileName)) {
        if (!create) throw new Error(`File not found: ${fileName}`);
        let content = new Uint8Array(0);
        let lastModified = Date.now();
        files.set(fileName, {
          kind: 'file',
          name: fileName,
          async createWritable() {
            const chunks = [];
            return {
              async write(chunk) {
                chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
              },
              async close() {
                const total = chunks.reduce((s, c) => s + c.byteLength, 0);
                content = new Uint8Array(total);
                let offset = 0;
                for (const c of chunks) {
                  content.set(c, offset);
                  offset += c.byteLength;
                }
                lastModified = Date.now();
              }
            };
          },
          async getFile() {
            const snap = content;
            return {
              name: fileName,
              size: snap.byteLength,
              lastModified,
              async arrayBuffer() {
                return snap.buffer.slice(snap.byteOffset, snap.byteOffset + snap.byteLength);
              }
            };
          }
        });
      }
      return files.get(fileName);
    },
    async removeEntry(entryName) {
      dirs.delete(entryName);
      files.delete(entryName);
    },
    async *values() {
      for (const d of dirs.values()) yield d;
      for (const f of files.values()) yield f;
    }
  };
}

describe('Module 14 — Platform Presets & Custom Preset Manager', () => {
  it('covers all 24 built-in platform preset features (326..349) plus required platforms', () => {
    const coveredFeatures = new Set(PLATFORM_PRESETS.map((p) => p.featureNumber));
    for (let feat = 326; feat <= 349; feat++) {
      assert.ok(coveredFeatures.has(feat), `Missing featureNumber ${feat}`);
    }

    // Spot-check key platform specs
    const waSticker = getBuiltInPreset('whatsapp-sticker');
    assert.equal(waSticker.width, 512);
    assert.equal(waSticker.height, 512);
    assert.equal(waSticker.format, 'webp');
    assert.equal(waSticker.maxBytes, 100 * 1024);

    const ml = getBuiltInPreset('mercadolivre-product');
    assert.equal(ml.background, '#FFFFFF');
    assert.equal(ml.width, 1200);

    const twitch = getBuiltInPreset('twitch-emotes');
    assert.deepEqual(
      twitch.variants.map((v) => v.width),
      [28, 56, 112]
    );

    const favicons = getBuiltInPreset('favicon-pack');
    assert.deepEqual(
      favicons.variants.map((v) => v.width),
      [16, 32, 48, 180, 192, 512]
    );

    const printA4 = getBuiltInPreset('print-a4');
    assert.equal(printA4.width, 2480);
    assert.equal(printA4.height, 3508);
    assert.equal(printA4.dpi, 300);

    const ecommerceList = listBuiltInPresets({ category: PRESET_CATEGORIES.ECOMMERCE });
    assert.ok(ecommerceList.length >= 4);
  });

  it('creates, updates, exports, imports, and resolves custom presets (feature 350)', () => {
    const manager = createCustomPresetManager();
    const saved = manager.save({
      name: 'Catálogo Loja VIP',
      icon: '⭐',
      width: 1500,
      height: 1500,
      fit: 'contain',
      format: 'avif',
      maxBytes: 250 * 1024,
      quality: 0.8
    });

    assert.equal(saved.id, 'custom-catalogo-loja-vip');
    assert.equal(saved.featureNumber, 350);
    assert.equal(resolvePreset('custom-catalogo-loja-vip', manager).format, 'avif');

    const json = manager.exportJson();
    const manager2 = createCustomPresetManager();
    manager2.importJson(json);
    assert.equal(manager2.list().length, 1);
    assert.ok(listAllPresets(manager2).length > PLATFORM_PRESETS.length);

    assert.equal(manager.remove(saved.id), true);
    assert.equal(manager.list().length, 0);
  });
});

describe('Module 15 — Developer Tools & Web Performance', () => {
  it('generates HTML <picture>+srcset, React/Next <Image>, Astro <Picture>, and CSS image-set()', () => {
    const srcset = generateSrcset('/img/banner.jpg', [800, 400, 1200], 'avif');
    assert.equal(
      srcset,
      '/img/banner-400w.avif 400w, /img/banner-800w.avif 800w, /img/banner-1200w.avif 1200w'
    );

    const picture = generatePictureTag({
      basePath: '/img/hero',
      widths: [400, 800, 1200],
      formats: ['avif', 'webp'],
      alt: 'Hero "Banner"',
      width: 1200,
      height: 630
    });
    assert.ok(picture.includes('<source type="image/avif"'));
    assert.ok(picture.includes('<source type="image/webp"'));
    assert.ok(picture.includes('width="1200" height="630"'));
    assert.ok(picture.includes('alt="Hero &quot;Banner&quot;"'));

    const nextCode = generateReactNextSnippet({
      src: '/img/hero.webp',
      alt: 'Hero',
      width: 1200,
      height: 630,
      priority: true
    });
    assert.ok(nextCode.includes("import Image from 'next/image'"));
    assert.ok(nextCode.includes('width={1200}'));
    assert.ok(nextCode.includes('priority'));

    const astroCode = generateAstroSnippet({
      src: '/src/assets/hero.png',
      alt: 'Hero',
      width: 1200,
      height: 630
    });
    assert.ok(astroCode.includes("import { Picture } from 'astro:assets'"));

    const css = generateCssImageSet({
      selector: '.banner',
      variants: [
        { url: 'hero-1x.avif', descriptor: '1x', type: 'image/avif' },
        { url: 'hero-2x.webp', descriptor: '2x', type: 'image/webp' }
      ]
    });
    assert.ok(css.includes('image-set('));
    assert.ok(css.includes('type("image/avif")'));

    const og = generateOpenGraphTags({
      title: 'Pixlim',
      description: 'Local compressor',
      imageUrl: 'https://example.com/og.jpg'
    });
    assert.ok(og.includes('og:image:width'));
    assert.ok(og.includes('twitter:card'));

    const fav = generateFaviconManifestAndLinks({ appName: 'Pixlim' });
    assert.equal(fav.manifest.icons.length, 2);
    assert.ok(fav.htmlLinks.includes('apple-touch-icon'));

    const placeholder = generateSvgPlaceholder({ width: 400, height: 300, shape: 'geometric' });
    assert.ok(placeholder.startsWith('<svg'));
  });

  it('packs sprites with MaxRects, composes RGBA buffer, and exports CSS & Phaser/Pixi JSON', () => {
    const sprites = [
      { id: 'player', width: 64, height: 64 },
      { id: 'coin', width: 32, height: 32 },
      { id: 'enemy', width: 48, height: 48 }
    ];
    const packed = packMaxRects(sprites, { maxWidth: 256, maxHeight: 256, padding: 2, powerOfTwo: true });
    assert.equal(packed.overflow.length, 0);
    assert.equal(packed.placements.length, 3);
    // Power of two dimensions
    assert.equal(packed.width & (packed.width - 1), 0);
    assert.equal(packed.height & (packed.height - 1), 0);

    // Ensure no overlap between placements
    for (let i = 0; i < packed.placements.length; i++) {
      for (let j = i + 1; j < packed.placements.length; j++) {
        const a = packed.placements[i];
        const b = packed.placements[j];
        const overlaps =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        assert.equal(overlaps, false, `Sprites ${a.id} and ${b.id} overlapped`);
      }
    }

    const css = generateSpritesheetCss(packed, { imageUrl: 'atlas.png', prefix: 'ico' });
    assert.ok(css.includes('.ico-player'));
    assert.ok(css.includes('background-position:'));

    const hashJson = generateSpritesheetJson(packed, { format: 'hash' });
    assert.ok(hashJson.frames.player);
    const phaserJson = generateSpritesheetJson(packed, { format: 'phaser3' });
    assert.equal(phaserJson.textures[0].frames.length, 3);

    // RGBA blitting test
    const red2x2 = new Uint8ClampedArray([
      255, 0, 0, 255, 255, 0, 0, 255,
      255, 0, 0, 255, 255, 0, 0, 255
    ]);
    const miniPack = packMaxRects([{ id: 'dot', width: 2, height: 2 }], { padding: 0 });
    const rgba = composeSpritesheetRgba(miniPack, {
      dot: { width: 2, height: 2, data: red2x2 }
    });
    assert.equal(rgba.width, 2);
    assert.equal(rgba.data[0], 255);
    assert.equal(rgba.data[3], 255);

    const sliced = sliceSpritesheetGrid({ sheetWidth: 128, sheetHeight: 64, cols: 4, rows: 2 });
    assert.equal(sliced.length, 8);
    assert.equal(sliced[0].width, 32);
  });

  it('converts ImageData to ASCII art, Braille Unicode, C uint8_t[] header, and pixel JSON', () => {
    // 4x4 checkerboard: top-left dark, bottom-right white
    const width = 4;
    const height = 4;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const val = x < 2 && y < 2 ? 0 : 255;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
    const img = { width, height, data };

    const ascii = imageDataToAscii(img, { cols: 4, aspectCorrection: 1 });
    assert.equal(ascii.split('\n').length, 4);
    assert.ok(ascii.includes('@'));
    assert.ok(ascii.includes(' '));

    const braille = imageDataToBraille(img, { cols: 2 });
    assert.equal([...braille].length, 2);
    // First Braille char has top-left 2x2 dark dots active (> U+2800), second is blank U+2800
    assert.ok(braille.codePointAt(0) > 0x2800);
    assert.equal(braille.codePointAt(1), 0x2800);

    const cRgb565 = imageDataToCHeader(img, { name: 'oled-logo', format: 'rgb565' });
    assert.equal(cRgb565.symbolName, 'oled_logo');
    assert.equal(cRgb565.bytes.length, 4 * 4 * 2);
    assert.ok(cRgb565.header.includes('const uint8_t oled_logo[32] PROGMEM'));

    const cMono = imageDataToCHeader(img, { name: 'mono_icon', format: 'mono' });
    assert.equal(cMono.bytes.length, 4); // 1 byte per 4px row

    const pxJson = imageDataToPixelJson(img);
    assert.equal(pxJson.pixels.length, 16);
  });

  it('validates Performance Budget and simulates LCP impact', () => {
    const images = [
      { name: 'hero.webp', bytes: 220 * 1024, width: 1600, height: 900 },
      { name: 'thumb.webp', bytes: 40 * 1024, width: 400, height: 300 }
    ];

    const budget = validatePerformanceBudget(images, {
      maxPageBytes: 250 * 1024,
      maxImageBytes: 150 * 1024
    });
    assert.equal(budget.passed, false);
    assert.equal(budget.offenders.length, 1);
    assert.equal(budget.offenders[0].name, 'hero.webp');

    const fastLcp = simulateLcpImpact(images, { connection: 'wifi' });
    const slowLcp = simulateLcpImpact(images, { connection: 'slow-3g' });
    assert.equal(fastLcp.heroImage, 'hero.webp');
    assert.ok(slowLcp.estimatedLcpMs > fastLcp.estimatedLcpMs);
    assert.equal(fastLcp.rating, 'good');
    assert.equal(slowLcp.rating, 'poor');
  });

  it('converts SVG to React JSX/TSX & Vue, encodes/decodes Base64, and loads .pixlimrc.json', async () => {
    const rawSvg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="2" style="color: red; stroke-opacity: 0.5" class="icon"><path stroke-linecap="round" fill-rule="evenodd" d="M5 12h14"/></svg>`;

    const tsx = convertSvgToJsx(rawSvg, { componentName: 'ArrowIcon', typescript: true });
    assert.ok(tsx.includes('export function ArrowIcon(props: React.SVGProps<SVGSVGElement>)'));
    assert.ok(tsx.includes('strokeWidth="2"'));
    assert.ok(tsx.includes('style={{ color: "red", strokeOpacity: "0.5" }}'));
    assert.ok(tsx.includes('className="icon"'));
    assert.ok(tsx.includes('strokeLinecap="round"'));
    assert.ok(tsx.includes('{...props}'));

    const vue = convertSvgToVue(rawSvg, { typescript: true });
    assert.ok(vue.includes('<script setup lang="ts">'));
    assert.ok(vue.includes('v-bind="$attrs"'));

    const payload = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const encoded = encodeBase64(payload, 'image/png');
    assert.ok(encoded.dataUri.startsWith('data:image/png;base64,'));
    const decoded = decodeBase64(encoded.dataUri);
    assert.equal(decoded.mimeType, 'image/png');
    assert.deepEqual(Array.from(decoded.bytes), Array.from(payload));

    const sizes = await estimateCompressionSizes('<svg><rect width="100" height="100"/></svg>'.repeat(10));
    assert.ok(sizes.rawBytes > 100);
    if (sizes.gzipBytes !== null) {
      assert.ok(sizes.gzipBytes < sizes.rawBytes);
    }

    const cfg = loadPixlimConfig('{"format":"avif","quality":0.75,"maxWidth":1920}');
    assert.equal(cfg.format, 'avif');
    assert.equal(cfg.quality, 0.75);
    assert.equal(cfg.maxWidth, 1920);
    assert.ok(serializePixlimConfig(cfg).includes('"avif"'));

    const queryCfg = parseHeadlessQueryParams('https://pixlim.app/?preset=whatsapp&format=webp&quality=0.8');
    assert.equal(queryCfg.preset, 'whatsapp');
    assert.equal(queryCfg.quality, 0.8);
  });
});

describe('Module 13 — Batch Pipeline, Rename Engine, Folders, Multi-part ZIP & FS/OPFS', () => {
  it('formats rename tokens ({name}, {slug}, {date}, {seq}) and deduplicates collisions', () => {
    assert.equal(slugifyText('Tênis Esportivo Edição #1!'), 'tenis-esportivo-edicao-1');

    const name = formatRenameToken(
      '{slug}-{date}-{seq}',
      {
        originalName: 'Camiseta Algodão Orgânico.PNG',
        date: '2026-12-15',
        seq: 7,
        format: 'webp'
      },
      { seqPadding: 3 }
    );
    assert.equal(name, 'camiseta-algodao-organico-2026-12-15-007.webp');

    const batch = renameBatchItems(
      [{ name: 'Foto.jpg', format: 'webp' }, { name: 'Foto.jpg', format: 'webp' }],
      { pattern: 'produto-{name}' }
    );
    assert.equal(batch[0].outputName, 'produto-Foto.webp');
    assert.equal(batch[1].outputName, 'produto-Foto-2.webp');
  });

  it('preserves nested folder structure and sanitizes traversal segments', () => {
    assert.equal(normalizeRelativePath('..\\catalogo//verao/../Praia/foto.jpg'), 'catalogo/verao/Praia/foto.jpg');

    const mapped = preserveFolderStructure(
      [
        { name: 'Camisa Azul.png', webkitRelativePath: 'Loja/Masculino/Camisa Azul.png', format: 'webp' },
        { name: 'Vestido Sol.png', webkitRelativePath: 'Loja/Feminino/Vestido Sol.png', format: 'webp' }
      ],
      { stripRootFolder: true, pattern: '{slug}-{seq}', seqPadding: 2 }
    );

    assert.equal(mapped[0].outputPath, 'Masculino/camisa-azul-01.webp');
    assert.equal(mapped[1].outputPath, 'Feminino/vestido-sol-02.webp');
  });

  it('splits archives into multi-part valid PKZIP blobs under maxPartBytes', async () => {
    const files = [
      { name: 'img1.webp', data: new Uint8Array(600) },
      { name: 'img2.webp', data: new Uint8Array(600) },
      { name: 'img3.webp', data: new Uint8Array(600) },
      { name: 'img4.webp', data: new Uint8Array(600) },
      { name: 'img5.webp', data: new Uint8Array(600) }
    ];

    const parts = await splitIntoMultipartZips(files, {
      maxPartBytes: 1600,
      baseName: 'catalogo'
    });

    assert.equal(parts.length, 3);
    assert.equal(parts[0].fileName, 'catalogo-parte-1.zip');
    for (const part of parts) {
      assert.ok(part.size <= 1600, `Part ${part.partNumber} exceeded 1600 bytes (${part.size})`);
      const view = new DataView(await part.blob.arrayBuffer());
      assert.equal(view.getUint32(0, true), 0x04034b50);
    }

    const totalBudget = computeBatchTotalTarget(10, 10 * 1024 * 1024);
    assert.ok(totalBudget.perImageTargetBytes > 900 * 1024);
    assert.ok(totalBudget.perImageTargetBytes < 1024 * 1024);
  });

  it('streams files via File System Access API, watches directories, and stages in OPFS', async () => {
    assert.equal(isFileSystemAccessSupported({}), false);
    assert.equal(isOpfsSupported({}), false);

    const mockRoot = createMockDirectoryHandle('export');
    const written = await writeFilesToDirectory(mockRoot, [
      { path: 'produtos/tenis-01.webp', data: new Uint8Array([10, 20, 30, 40]) },
      { path: 'produtos/tenis-02.webp', data: new Blob([new Uint8Array([50, 60])]) }
    ]);
    assert.equal(written.length, 2);
    assert.equal(written[0].bytesWritten, 4);

    // Watch folder scan detects initial files and only emits newly added files on subsequent scan
    const events = [];
    const watcher = createDirectoryWatcher(mockRoot, {
      onNewFiles: (fresh) => events.push(fresh)
    });
    const firstScan = await watcher.scanOnce();
    assert.equal(firstScan.length, 2);
    const secondScan = await watcher.scanOnce();
    assert.equal(secondScan.length, 0);

    await writeFilesToDirectory(mockRoot, [
      { path: 'produtos/tenis-03.webp', data: new Uint8Array([99]) }
    ]);
    const thirdScan = await watcher.scanOnce();
    assert.equal(thirdScan.length, 1);
    assert.equal(thirdScan[0].relativePath, 'produtos/tenis-03.webp');

    // OPFS scratch store streaming read/write/clear
    const opfsRoot = createMockDirectoryHandle('opfs');
    const store = createOpfsScratchStore({ getRoot: async () => opfsRoot });
    await store.write('job-1.webp', new Uint8Array([1, 2, 3, 4, 5]));
    const keys = await store.list();
    assert.deepEqual(keys, ['job-1.webp']);
    const roundtrip = await store.readBytes('job-1.webp');
    assert.deepEqual(Array.from(roundtrip), [1, 2, 3, 4, 5]);
    await store.clear();
  });

  it('runs batch workflow pipelines with priority, pause/resume, dry-run, deduplication, and CSV/JSON summary', async () => {
    const wfJson = exportWorkflowJson({
      name: 'E-commerce WebP 1080',
      steps: [
        { type: 'auto-orient' },
        { type: 'resize', width: 1080 },
        { type: 'encode', format: 'webp', maxBytes: 300 * 1024 }
      ]
    });
    const wf = importWorkflowJson(wfJson);
    assert.equal(validateWorkflow(wf).steps.length, 3);

    // SHA-256 deduplication
    const dupCheck = await deduplicateBatchByHash([
      { name: 'a.jpg', data: new Uint8Array([1, 2, 3]) },
      { name: 'b.jpg', data: new Uint8Array([1, 2, 3]) },
      { name: 'c.jpg', data: new Uint8Array([4, 5, 6]) }
    ]);
    assert.equal(dupCheck.unique.length, 2);
    assert.equal(dupCheck.duplicates.length, 1);
    assert.equal(dupCheck.duplicates[0].duplicateOf, 'a.jpg');

    const executionOrder = [];
    const runner = createBatchWorkflowRunner({
      workflow: wf,
      concurrency: 1,
      stepHandlers: {
        encode: async (state, step, item) => {
          executionOrder.push(item.id);
          return {
            format: step.format,
            outputSize: Math.round(item.originalSize * 0.4),
            data: new Uint8Array(16)
          };
        }
      }
    });

    runner.enqueue([
      { id: 'first', name: 'first.jpg', originalSize: 100_000, width: 2000, height: 1000 },
      { id: 'vip', name: 'vip.jpg', originalSize: 200_000, width: 2000, height: 1000 }
    ]);
    runner.prioritize('vip');

    // Dry-run does not mutate status or call handlers
    const dry = await runner.run({ dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(executionOrder.length, 0);
    assert.ok(dry.results[0].outputSize < 200_000);

    // Test pause & resume during actual execution
    runner.pause();
    const runPromise = runner.run();
    setTimeout(() => runner.resume(), 15);
    const actual = await runPromise;

    assert.equal(actual.cancelled, false);
    assert.deepEqual(executionOrder, ['vip', 'first']);
    assert.equal(actual.results[0].width, undefined);
    assert.equal(runner.getQueue()[0].width, 1080); // Resized from 2000 -> 1080

    // Sort, filter, and CSV/JSON summary exports
    const sorted = sortBatchItems(runner.getQueue(), 'originalSize', 'asc');
    assert.equal(sorted[0].id, 'first');
    const filtered = filterBatchItems(runner.getQueue(), { status: 'done', minBytes: 50_000 });
    assert.equal(filtered.length, 1);

    const csv = exportBatchSummaryCsv(actual.results);
    assert.ok(csv.includes('original_name,output_name'));
    assert.ok(csv.includes('vip.jpg,vip.webp'));

    const summaryJson = JSON.parse(exportBatchSummaryJson(actual.results));
    assert.equal(summaryJson.count, 2);
    assert.equal(summaryJson.totalOriginalBytes, 300_000);
    assert.equal(summaryJson.totalOutputBytes, 120_000);
    assert.equal(summaryJson.totalSavingsPercent, 60);
  });
});


it('validates map bounds and emits escaped image map attributes', () => {
  const input = {
    src: './foto.png', dimensions: { width: 40, height: 25 },
    areas: [{ shape: 'rect', coords: [0, 0, 40, 25], href: '/catalogo?a=1&b=2', label: '"Catálogo"' }]
  };
  const code = generateImageMap(input);
  assert.match(code, /usemap="#pixlim-mapa"/);
  assert.match(code, /href="\/catalogo\?a=1&amp;b=2" alt="&quot;Catálogo&quot;"/);
  input.areas[0].coords[2]++;
  assert.throws(() => generateImageMap(input), /caber na imagem/);
});

it('turns a shared e-commerce link into a preset job with the requested output format', () => {
  const job = projectJob(readQueryConfig('?preset=ecommerce&format=png'), 'image/jpeg');
  assert.equal(job.mode, 'preset');
  assert.equal(job.options.preset.id, 'shopify-product');
  assert.equal(job.options.preset.outputOverride, 'image/png');
  assert.throws(() => readQueryConfig('?maxWidth=Infinity'), /maxWidth/);
});


it('honors reprioritization in a paused batch and aborts the active handler on cancellation', async () => {
  const started = [];
  let notifyStarted;
  const ready = new Promise((resolve) => { notifyStarted = resolve; });
  const runner = createBatchWorkflowRunner({
    concurrency: 1,
    stepHandlers: {
      encode: async (_state, _step, item, signal) => {
        started.push(item.id);
        notifyStarted();
        await new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }
    }
  });
  runner.enqueue([{ id: 'first' }, { id: 'second' }]);
  const result = runner.run();
  runner.pause();
  runner.prioritize('second');
  runner.resume();
  await ready;
  assert.deepEqual(started, ['second']);
  runner.cancel();
  const report = await result;
  assert.equal(report.cancelled, true);
  assert.equal(report.results[0].status, 'cancelled');
  assert.equal(runner.getQueue().find(({ id }) => id === 'first').status, 'pending');
});
