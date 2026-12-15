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
const loadJxlDecoder = lazyFactory('jxl/codec/dec/jxl_dec');

export const mozjpeg = {
  async encode({ data, width, height }, opts) {
    const [{ defaultOptions }, encoder] = await Promise.all([
      import('../../public/codecs/mozjpeg/meta.js'),
      loadMozEncoder()
    ]);
    const { quality = 82, progressive = true } = opts;
    return encoder.encode(data, width, height, { ...defaultOptions, quality, progressive });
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
      ...defaultOptions, quality: lossless ? 100 : quality, lossless, effort
    });
  },
  async decode(bytes) {
    const decoder = await loadJxlDecoder();
    const result = decoder.decode(bytes);
    if (!result) throw new Error('JPEG XL inválido ou incompatível.');
    return { width: result.width, height: result.height, data: result.data };
  }
};
