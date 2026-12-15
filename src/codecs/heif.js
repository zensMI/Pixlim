import { checkedPixelCount } from './raster-limits.js';

let loader;

async function getLibheif() {
  loader ??= (async () => {
    const { default: createLibheif } = await import('../../public/codecs/libheif/libheif-wasm/libheif-bundle.mjs');
    return createLibheif();
  })();
  try {
    return await loader;
  } catch {
    loader = undefined;
    throw new Error('Não foi possível carregar o codec HEIC/HEIF. Abra o formato uma vez com conexão para usá-lo offline.');
  }
}

export async function decode(bytes) {
  const lib = await getLibheif();
  const decoder = new lib.HeifDecoder();
  let images = [];
  let result;
  try {
    images = decoder.decode(bytes);
    const primary = images.find((image) => image.is_primary()) ?? images[0];
    if (!primary) throw new Error('Não foi encontrada uma imagem HEIC/HEIF compatível.');
    checkedPixelCount(primary.get_width(), primary.get_height());
    result = await lib.heif_js_decode_image2(
      primary.handle,
      lib.heif_colorspace.heif_colorspace_RGB,
      lib.heif_chroma.heif_chroma_interleaved_RGBA
    );
    if (!result?.image || result.code) throw new Error('Não foi possível decodificar o HEIC/HEIF.');
    const { width, height } = result;
    const data = new Uint8ClampedArray(checkedPixelCount(width, height) * 4);
    const channel = result.channels.find(({ id }) => id === lib.heif_channel.heif_channel_interleaved);
    const rowBytes = width * 4;
    if (!channel || channel.stride < rowBytes || channel.data.length < channel.stride * height) {
      throw new Error('Os dados de cor do HEIC/HEIF estão incompletos.');
    }
    for (let y = 0; y < height; y++) {
      const offset = y * channel.stride;
      data.set(channel.data.subarray(offset, offset + rowBytes), y * rowBytes);
    }
    return { data, width, height };
  } finally {
    if (result?.image) lib.heif_image_release(result.image);
    for (const image of images) image.free();
    if (decoder.decoder) lib.heif_context_free(decoder.decoder);
  }
}
