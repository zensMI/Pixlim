import { CodecUnavailableError } from './registry.js';

const vendor = new URL('../../public/codecs/', import.meta.url);

function lazyFactory(path) {
  let instance;
  return () => {
    instance ??= (async () => {
      try {
        const script = new URL(`${path}.js`, vendor);
        const { default: createModule } = await import(script);
        const response = await fetch(new URL(`${path}.wasm`, vendor));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const wasmBinary = await response.arrayBuffer();
        return await createModule({ noInitialRun: true, wasmBinary });
      } catch (error) {
        instance = undefined;
        throw new CodecUnavailableError(
          path.split('/')[0],
          navigator.onLine
            ? `Falha ao carregar o codec: ${error.message}`
            : 'O codec precisa ser carregado uma vez com conexão antes de funcionar offline.'
        );
      }
    })();
    return instance;
  };
}

const loadMozEncoder = lazyFactory('mozjpeg/codec/enc/mozjpeg_enc');
const loadJxlEncoder = lazyFactory('jxl/codec/enc/jxl_enc');
const loadAvifEncoder = lazyFactory('avif/codec/enc/avif_enc');
const loadWebpEncoder = lazyFactory('webp/codec/enc/webp_enc');
const loadJxlDecoder = lazyFactory('jxl/codec/dec/jxl_dec');

export const mozjpeg = {
  async encode({ data, width, height }, opts) {
    if (opts.chroma === '422') return (await import('./raster-wasm.js')).encode422({ data,width,height },opts);
    const [{ defaultOptions }, encoder] = await Promise.all([
      import('../../public/codecs/mozjpeg/meta.js'),
      loadMozEncoder()
    ]);
    const { quality = 82, progressive = true } = opts;
    const sampling = ['444','420'].includes(opts.chroma)
      ? { auto_subsample: false, chroma_subsample: opts.chroma === '444' ? 1 : 2 } : {};
    return encoder.encode(data, width, height, { ...defaultOptions, quality, progressive, ...sampling });
  }
};

export const jxl = {
  async encode({ data, width, height }, opts) {
    const [{ defaultOptions }, encoder] = await Promise.all([
      import('../../public/codecs/jxl/meta.js'),
      loadJxlEncoder()
    ]);
    const { quality = 80, lossless = false, effort = 5 } = opts;
    return encoder.encode(data, width, height, {
      ...defaultOptions, quality: lossless ? 100 : quality, lossless, effort: Math.max(1, effort)
    });
  },
  async decode(bytes) {
    const decoder = await loadJxlDecoder();
    const result = decoder.decode(bytes);
    if (!result) throw new Error('JPEG XL inválido ou incompatível.');
    return { width: result.width, height: result.height, data: result.data };
  }
};

export const avif = {
  async encode({ data, width, height }, { quality = 82, lossless = false, effort = 3 }) {
    const encoder = await loadAvifEncoder();
    const { defaultOptions } = await import('../../public/codecs/avif/meta.js');
    const settings = { ...defaultOptions, quality, speed: 9 - effort, lossless };
    if (lossless) Object.assign(settings, { quality: 100, qualityAlpha: -1, subsample: 3 });
    const bytes = encoder.encode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height, settings);
    if (!bytes?.length) throw new Error('Falha ao codificar AVIF.');
    return bytes;
  }
};

export const webp = {
  async encode({ data, width, height }, { effort = 3, lossless = true, quality = 82 }) {
    const encoder = await loadWebpEncoder();
    const { defaultOptions } = await import('../../public/codecs/webp/meta.js');
    const bytes = encoder.encode(data, width, height, {
      ...defaultOptions, lossless: Number(lossless), quality: lossless ? 100 : quality, exact: Number(lossless), method: Math.round(effort * 6 / 9)
    });
    if (!bytes?.length) throw new Error('Falha ao codificar WebP.');
    return bytes;
  }
};
