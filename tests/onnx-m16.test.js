import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  M16_ONNX_MODELS,
  M16_ONNX_MODEL_IDS,
  getM16ModelDescriptor,
  shouldUseOnnx,
  isM16ModelInstalled,
  installM16OnnxModel,
  removeM16OnnxModel,
  runOptionalOnnxModel
} from '../src/ai/onnx-m16.js';

import {
  detectLicensePlates,
  detectLicensePlatesOnnx,
  blurLicensePlates,
  blurLicensePlatesOnnx
} from '../src/ai/plate-detect.js';
import {
  colorizeGrayscale,
  colorizeGrayscaleOnnx
} from '../src/ai/colorize.js';
import {
  denoiseNightPhoto,
  denoiseNightPhotoOnnx
} from '../src/ai/night-denoise.js';
import {
  restoreFaceRegion,
  restoreFaceRegionOnnx
} from '../src/ai/face-restore.js';
import {
  inpaintRegion,
  inpaintRegionOnnx
} from '../src/ai/inpaint.js';
import {
  translateOcrText,
  translateOcrTextOnnx,
  translateOcrBlocks,
  translateOcrBlocksOnnx
} from '../src/ai/ocr-translate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function makeMemoryStore() {
  const map = new Map();
  return {
    map,
    async match(key) {
      return map.get(key) ?? null;
    },
    async put(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      return map.delete(key);
    },
    async keys() {
      return [...map.keys()].map((url) => ({ url }));
    }
  };
}

function makeTestImage(w, h, fill = [120, 120, 120, 200]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return { width: w, height: h, data };
}

describe('onnx-m16 registry, installer, and runOptionalOnnxModel', () => {
  it('defines descriptors for all 6 optional M16 ONNX models', () => {
    const expectedIds = [
      'plate-detect-onnx',
      'colorize-onnx',
      'night-denoise-onnx',
      'face-restore-onnx',
      'inpaint-onnx',
      'ocr-translate-onnx'
    ];
    assert.deepEqual([...M16_ONNX_MODEL_IDS], expectedIds);

    for (const id of expectedIds) {
      const desc = getM16ModelDescriptor(id);
      assert.equal(desc.id, id);
      assert.equal(desc.optional, true);
      assert.equal(desc.backend, 'onnx');
      assert.ok(desc.file.endsWith('.onnx'));
      assert.ok(desc.runtimeFiles.includes('ort.wasm.min.mjs'));
      assert.ok(desc.url.includes('/public/models/'));
    }

    assert.equal(Object.keys(M16_ONNX_MODELS).length, 6);
    assert.throws(() => getM16ModelDescriptor('unknown-model-onnx'), RangeError);
    assert.equal(shouldUseOnnx(undefined), false);
    assert.equal(shouldUseOnnx({}), false);
    assert.equal(shouldUseOnnx({ useOnnx: true }), true);
    assert.equal(shouldUseOnnx({ onnxSession: { run: async () => ({}) } }), true);
    assert.equal(shouldUseOnnx({ useOnnx: false, onnxSession: { run: async () => ({}) } }), false);
  });

  it('installs, verifies SHA-256, checks presence, and removes optional M16 models in Cache Storage', async () => {
    const store = makeMemoryStore();
    const payload = new Uint8Array([0x4f, 0x4e, 0x4e, 0x58, 1, 2, 3, 4]);
    const digest = await crypto.subtle.digest('SHA-256', payload);
    const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');

    assert.equal(await isM16ModelInstalled('colorize-onnx', { store }), false);

    // Tampered SHA-256 must fail before caching
    await assert.rejects(
      installM16OnnxModel('colorize-onnx', {
        store,
        bytes: payload.byteLength,
        sha256: '0'.repeat(64),
        fetcher: async () => new Response(payload, { status: 200 })
      }),
      /Pacote inválido/
    );
    assert.equal(await isM16ModelInstalled('colorize-onnx', { store }), false);

    // Valid SHA-256 succeeds and caches
    const installed = await installM16OnnxModel('colorize-onnx', {
      store,
      bytes: payload.byteLength,
      sha256,
      fetcher: async () => new Response(payload, { status: 200 })
    });
    assert.equal(installed.cached, true);
    assert.equal(installed.sha256, sha256);
    assert.equal(installed.bytes, payload.byteLength);
    assert.equal(await isM16ModelInstalled('colorize-onnx', { store }), true);

    assert.equal(await removeM16OnnxModel('colorize-onnx', { store }), true);
    assert.equal(await isM16ModelInstalled('colorize-onnx', { store }), false);
  });

  it('runs injected onnxSession and cached ORT WASM sessions, and falls back deterministically when offline', async () => {
    // 1. Offline / not installed fallback
    const fallbackRes = await runOptionalOnnxModel(
      'night-denoise-onnx',
      () => ({ type: 'float32', data: new Float32Array(12), dims: [1, 3, 2, 2] }),
      () => ({ ok: 'js' })
    );
    assert.equal(fallbackRes.backend, 'js-fallback');
    assert.equal(fallbackRes.reason, 'model-not-installed');
    assert.deepEqual(fallbackRes.result, { ok: 'js' });

    // 2. Injected mock onnxSession (never released by runner)
    let injectedReleased = false;
    const injectedSession = {
      inputNames: ['input'],
      outputNames: ['output'],
      async run(feeds) {
        assert.ok(feeds.input);
        return { output: { data: new Float32Array([42]) } };
      },
      async release() {
        injectedReleased = true;
      }
    };
    const onnxRes = await runOptionalOnnxModel(
      'night-denoise-onnx',
      { type: 'float32', data: new Float32Array(12), dims: [1, 3, 2, 2] },
      () => ({ ok: 'js' }),
      {
        onnxSession: injectedSession,
        postprocess: (outputs) => outputs.output.data[0]
      }
    );
    assert.equal(onnxRes.backend, 'onnx');
    assert.equal(onnxRes.result, 42);
    assert.equal(injectedReleased, false);

    // 3. Cached Cache Storage + ORT WASM session lifecycle
    const store = makeMemoryStore();
    const weights = new Uint8Array([9, 8, 7, 6]);
    await installM16OnnxModel('inpaint-onnx', {
      store,
      fetcher: async () => new Response(weights, { status: 200 })
    });

    let createdProviders = null;
    let cachedSessionReleased = false;
    class MockTensor {
      constructor(type, data, dims) {
        this.type = type;
        this.data = data;
        this.dims = dims;
      }
    }
    const mockOrt = {
      env: { wasm: {} },
      Tensor: MockTensor,
      InferenceSession: {
        async create(buffer, opts) {
          assert.equal(buffer.byteLength, 4);
          createdProviders = opts.executionProviders;
          return {
            inputNames: ['input'],
            outputNames: ['output'],
            async run(feeds) {
              assert.ok(feeds.input instanceof MockTensor);
              return { output: { data: new Float32Array([99]) } };
            },
            async release() {
              cachedSessionReleased = true;
            }
          };
        }
      }
    };

    const cachedRun = await runOptionalOnnxModel(
      'inpaint-onnx',
      { type: 'float32', data: new Float32Array(16), dims: [1, 4, 2, 2] },
      () => 'fallback',
      {
        store,
        ort: mockOrt,
        postprocess: (outputs) => outputs.output.data[0]
      }
    );
    assert.equal(cachedRun.backend, 'onnx');
    assert.deepEqual(createdProviders, ['wasm']);
    assert.equal(mockOrt.env.wasm.numThreads, 1);
    assert.ok(mockOrt.env.wasm.wasmPaths.includes('/public/models/'));
    assert.equal(cachedRun.result, 99);
    assert.equal(cachedSessionReleased, true);

    // 4. Error fallback vs strictOnnx
    const brokenSession = {
      async run() {
        throw new Error('WASM OOM');
      }
    };
    const errFallback = await runOptionalOnnxModel(
      'colorize-onnx',
      { type: 'float32', data: new Float32Array(4), dims: [1, 1, 2, 2] },
      () => 'recovered',
      { onnxSession: brokenSession }
    );
    assert.equal(errFallback.backend, 'js-fallback');
    assert.equal(errFallback.reason, 'onnx-error');
    assert.equal(errFallback.result, 'recovered');

    await assert.rejects(
      runOptionalOnnxModel(
        'colorize-onnx',
        { type: 'float32', data: new Float32Array(4), dims: [1, 1, 2, 2] },
        () => 'recovered',
        { onnxSession: brokenSession, strictOnnx: true }
      ),
      /WASM OOM/
    );
  });
});

describe('M16 modules optional ONNX + JS fallback integration', () => {
  it('plate-detect: runs mock ONNX detection/redaction and falls back offline to pure JS', async () => {
    const img = makeTestImage(120, 80, [40, 45, 50, 255]);
    const mockSession = {
      inputNames: ['input'],
      async run(feeds) {
        assert.deepEqual(feeds.input.dims, [1, 3, 80, 120]);
        // Normalized [x, y, w, h, conf] for a 60x20 box at (30, 24)
        return {
          output: {
            data: new Float32Array([0.25, 0.3, 0.5, 0.25, 0.92])
          }
        };
      }
    };

    const onnxDetected = await detectLicensePlates(img, { useOnnx: true, onnxSession: mockSession });
    assert.equal(onnxDetected.backend, 'onnx');
    assert.equal(onnxDetected.length, 1);
    assert.deepEqual(onnxDetected[0], {
      x: 30,
      y: 24,
      width: 60,
      height: 20,
      confidence: 0.92,
      aspectRatio: 3
    });

    const onnxBlur = await blurLicensePlates(img, { useOnnx: true, onnxSession: mockSession, mode: 'blur', radius: 3 });
    assert.equal(onnxBlur.backend, 'onnx');
    assert.equal(onnxBlur.regions.length, 1);
    assert.equal(onnxBlur.imageData.width, 120);

    // Offline fallback matches pure-JS output deterministically
    const syncRegions = detectLicensePlates(img);
    const fbDetected = await detectLicensePlatesOnnx(img);
    assert.equal(fbDetected.backend, 'js-fallback');
    assert.deepEqual(fbDetected.regions, syncRegions);

    const fbBlur = await blurLicensePlatesOnnx(img, { mode: 'pixelate' });
    assert.equal(fbBlur.backend, 'js-fallback');
    assert.deepEqual(fbBlur.regions, syncRegions);
  });

  it('colorize: runs mock ONNX RGB/CbCr colorization and falls back offline to pure JS', async () => {
    const img = makeTestImage(16, 12, [128, 128, 128, 210]);
    const n = img.width * img.height;
    const rgbOut = new Float32Array(3 * n);
    for (let p = 0; p < n; p++) {
      rgbOut[p] = 0.8;         // R
      rgbOut[n + p] = 0.4;     // G
      rgbOut[2 * n + p] = 0.2; // B
    }
    const mockSession = {
      inputNames: ['input'],
      async run(feeds) {
        assert.deepEqual(feeds.input.dims, [1, 1, 12, 16]);
        return { output: { data: rgbOut } };
      }
    };

    const onnxOut = await colorizeGrayscale(img, { useOnnx: true, onnxSession: mockSession, strength: 1 });
    assert.equal(onnxOut.backend, 'onnx');
    assert.equal(onnxOut.data[0], Math.round(0.8 * 255));
    assert.equal(onnxOut.data[1], Math.round(0.4 * 255));
    assert.equal(onnxOut.data[2], Math.round(0.2 * 255));
    assert.equal(onnxOut.data[3], 210);

    const syncOut = colorizeGrayscale(img, { preset: 'portrait', strength: 0.8 });
    const fbOut = await colorizeGrayscaleOnnx(img, { preset: 'portrait', strength: 0.8 });
    assert.equal(fbOut.backend, 'js-fallback');
    assert.deepEqual(Array.from(fbOut.imageData.data), Array.from(syncOut.data));

    // Also verify 2-channel CbCr ONNX output
    const cbcrOut = new Float32Array(2 * n);
    for (let p = 0; p < n; p++) {
      cbcrOut[p] = -0.05;
      cbcrOut[n + p] = 0.08;
    }
    const cbcrRes = await colorizeGrayscaleOnnx(img, {
      strength: 1,
      onnxSession: { async run() { return { output: { data: cbcrOut } }; } }
    });
    assert.equal(cbcrRes.backend, 'onnx');
    assert.ok(cbcrRes.imageData.data[0] > cbcrRes.imageData.data[2]);
  });

  it('night-denoise: runs mock ONNX denoising and falls back offline to pure JS', async () => {
    const img = makeTestImage(12, 10, [30, 35, 45, 190]);
    const n = img.width * img.height;
    const cleanOut = new Float32Array(3 * n);
    for (let p = 0; p < n; p++) {
      cleanOut[p] = 0.2;
      cleanOut[n + p] = 0.3;
      cleanOut[2 * n + p] = 0.4;
    }
    const mockSession = {
      inputNames: ['input'],
      async run(feeds) {
        assert.deepEqual(feeds.input.dims, [1, 3, 10, 12]);
        return { output: { data: cleanOut } };
      }
    };

    const onnxOut = await denoiseNightPhoto(img, { useOnnx: true, onnxSession: mockSession, strength: 1 });
    assert.equal(onnxOut.backend, 'onnx');
    assert.equal(onnxOut.data[0], 51);
    assert.equal(onnxOut.data[1], Math.round(0.3 * 255));
    assert.equal(onnxOut.data[2], 102);
    assert.equal(onnxOut.data[3], 190);

    const syncOut = denoiseNightPhoto(img, { strength: 0.7 });
    const fbOut = await denoiseNightPhotoOnnx(img, { strength: 0.7 });
    assert.equal(fbOut.backend, 'js-fallback');
    assert.deepEqual(Array.from(fbOut.imageData.data), Array.from(syncOut.data));
  });

  it('face-restore: runs mock ONNX ROI restoration keeping outside pixels unchanged, and falls back offline', async () => {
    const img = makeTestImage(20, 20, [180, 140, 120, 230]);
    const region = { x: 4, y: 5, width: 8, height: 6 };
    const rn = region.width * region.height;
    const restoredRoi = new Float32Array(3 * rn);
    for (let p = 0; p < rn; p++) {
      restoredRoi[p] = 0.75;
      restoredRoi[rn + p] = 0.5;
      restoredRoi[2 * rn + p] = 0.25;
    }
    const mockSession = {
      inputNames: ['input'],
      async run(feeds) {
        assert.deepEqual(feeds.input.dims, [1, 3, 6, 8]);
        return { output: { data: restoredRoi } };
      }
    };

    const onnxOut = await restoreFaceRegion(img, region, { useOnnx: true, onnxSession: mockSession, strength: 1 });
    assert.equal(onnxOut.backend, 'onnx');
    // Inside ROI updated
    const insideIdx = (6 * 20 + 6) * 4;
    assert.equal(onnxOut.data[insideIdx], Math.round(0.75 * 255));
    assert.equal(onnxOut.data[insideIdx + 3], 230);
    // Outside ROI bit-for-bit identical
    const outsideIdx = (1 * 20 + 1) * 4;
    assert.equal(onnxOut.data[outsideIdx], 180);
    assert.equal(onnxOut.data[outsideIdx + 1], 140);
    assert.equal(onnxOut.data[outsideIdx + 2], 120);
    assert.equal(onnxOut.data[outsideIdx + 3], 230);

    const syncOut = restoreFaceRegion(img, region, { strength: 0.75 });
    const fbOut = await restoreFaceRegionOnnx(img, region, { strength: 0.75 });
    assert.equal(fbOut.backend, 'js-fallback');
    assert.deepEqual(Array.from(fbOut.imageData.data), Array.from(syncOut.data));
  });

  it('inpaint: runs mock ONNX 4-channel inpainting keeping unmasked pixels unchanged, and falls back offline', async () => {
    const img = makeTestImage(16, 16, [60, 120, 180, 240]);
    const mask = new Uint8Array(16 * 16);
    mask[8 * 16 + 8] = 255;
    mask[8 * 16 + 9] = 255;
    const total = 16 * 16;
    const inpainted = new Float32Array(3 * total);
    for (let p = 0; p < total; p++) {
      inpainted[p] = 0.5;
      inpainted[total + p] = 0.5;
      inpainted[2 * total + p] = 0.5;
    }

    const mockSession = {
      inputNames: ['input'],
      async run(feeds) {
        assert.deepEqual(feeds.input.dims, [1, 4, 16, 16]);
        // Masked pixels must be zeroed in RGB channels and 1 in mask channel
        assert.equal(feeds.input.data[8 * 16 + 8], 0);
        assert.equal(feeds.input.data[3 * total + 8 * 16 + 8], 1);
        assert.equal(feeds.input.data[3 * total + 0], 0);
        return { output: { data: inpainted } };
      }
    };

    const onnxOut = await inpaintRegion(img, mask, { useOnnx: true, onnxSession: mockSession });
    assert.equal(onnxOut.backend, 'onnx');
    const maskedIdx = (8 * 16 + 8) * 4;
    assert.equal(onnxOut.data[maskedIdx], 128);
    assert.equal(onnxOut.data[maskedIdx + 3], 240);
    // Unmasked pixel stays untouched
    assert.equal(onnxOut.data[0], 60);
    assert.equal(onnxOut.data[1], 120);
    assert.equal(onnxOut.data[2], 180);
    assert.equal(onnxOut.data[3], 240);

    const syncOut = inpaintRegion(img, mask, { iterations: 40 });
    const fbOut = await inpaintRegionOnnx(img, mask, { iterations: 40 });
    assert.equal(fbOut.backend, 'js-fallback');
    assert.deepEqual(Array.from(fbOut.imageData.data), Array.from(syncOut.data));
  });

  it('ocr-translate: runs mock ONNX translation for text/blocks and falls back offline to pure JS', async () => {
    const encoded = new TextEncoder().encode('Saída de Emergência Neural');
    const mockSession = {
      inputNames: ['input_ids'],
      async run(feeds) {
        assert.equal(feeds.input_ids.dims[0], 1);
        return { output: { data: Int32Array.from(encoded) } };
      }
    };

    const onnxText = await translateOcrText('Emergency Exit', {
      from: 'en',
      to: 'pt',
      useOnnx: true,
      onnxSession: mockSession
    });
    assert.equal(onnxText, 'Saída de Emergência Neural');

    const onnxWrapped = await translateOcrTextOnnx('Emergency Exit', {
      from: 'en',
      to: 'pt',
      onnxSession: mockSession
    });
    assert.equal(onnxWrapped.backend, 'onnx');
    assert.equal(onnxWrapped.text, 'Saída de Emergência Neural');

    const blocks = [{ text: 'Emergency Exit', bbox: { x: 0, y: 0, width: 50, height: 20 } }];
    const onnxBlocks = await translateOcrBlocks(blocks, {
      from: 'en',
      to: 'pt',
      useOnnx: true,
      onnxSession: mockSession
    });
    assert.equal(onnxBlocks.backend, 'onnx');
    assert.equal(onnxBlocks[0].translatedText, 'Saída de Emergência Neural');

    const fbText = await translateOcrTextOnnx('Emergency Exit', { from: 'en', to: 'pt' });
    assert.equal(fbText.backend, 'js-fallback');
    assert.equal(fbText.text, translateOcrText('Emergency Exit', { from: 'en', to: 'pt' }));

    const fbBlocks = await translateOcrBlocksOnnx(blocks, { from: 'en', to: 'pt' });
    assert.equal(fbBlocks.backend, 'js-fallback');
    assert.deepEqual(fbBlocks.blocks, translateOcrBlocks(blocks, { from: 'en', to: 'pt' }));
  });

  it('registers src/ai/onnx-m16.js in sw.js precache ASSETS', async () => {
    const swContent = await readFile(path.join(ROOT_DIR, 'sw.js'), 'utf8');
    assert.match(swContent, /'\.\/src\/ai\/onnx-m16\.js'/);
  });
});
