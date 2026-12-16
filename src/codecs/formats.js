/**
 * Metadata catalog of extended Pixlim codecs for UI dropdowns and format detection.
 */
export const EXTENDED_CODEC_FORMATS = [
  { id: 'psd', mimeType: 'image/vnd.adobe.photoshop', ext: 'psd', label: 'Photoshop (.psd)', decodeOnly: true, wasm: false },
  { id: 'dds', mimeType: 'image/vnd-ms.dds', ext: 'dds', label: 'DDS (DXT1/DXT5)' },
  { id: 'png8', mimeType: 'image/png', ext: 'png', label: 'PNG-8 (Quantizado)' },
  { id: 'png32', mimeType: 'image/png', ext: 'png', label: 'PNG-32 (Lossless)' },
  { id: 'mozjpeg', mimeType: 'image/jpeg', ext: 'jpg', label: 'JPEG avançado (MozJPEG / 4:2:2)', wasm: true },
  { id: 'jxl', mimeType: 'image/jxl', ext: 'jxl', label: 'JPEG XL (.jxl)', wasm: true },
  { id: 'libheif', mimeType: 'image/heic', ext: 'heic', label: 'HEIC / HEIF (iOS)', wasm: true, decodeOnly: true },
  { id: 'avif-wasm', mimeType: 'image/avif', ext: 'avif', label: 'AVIF (WASM)', wasm: true },
  { id: 'avif-lossless', mimeType: 'image/avif', ext: 'avif', label: 'AVIF sem perda', wasm: true },
  { id: 'webp-lossless', mimeType: 'image/webp', ext: 'webp', label: 'WebP sem perda', wasm: true },
  { id: 'tiff', mimeType: 'image/tiff', ext: 'tiff', label: 'TIFF (.tiff)', wasm: true },
  { id: 'ico', mimeType: 'image/x-icon', ext: 'ico', label: 'ICO Multi-resolução (16–256px)' },
  { id: 'cur', mimeType: 'image/x-win-bitmap', ext: 'cur', label: 'CUR (Cursor Windows)' },
  { id: 'bmp', mimeType: 'image/bmp', ext: 'bmp', label: 'BMP (24/32-bit)' },
  { id: 'tga', mimeType: 'image/x-tga', ext: 'tga', label: 'TGA (Targa 24/32-bit)' },
  { id: 'qoi', mimeType: 'image/qoi', ext: 'qoi', label: 'QOI (Quite OK Image)' },
  { id: 'ppm', mimeType: 'image/x-portable-pixmap', ext: 'ppm', label: 'PPM (Netpbm RGB)' },
  { id: 'pgm', mimeType: 'image/x-portable-graymap', ext: 'pgm', label: 'PGM (Netpbm Gray)' },
  { id: 'pbm', mimeType: 'image/x-portable-bitmap', ext: 'pbm', label: 'PBM (Netpbm 1-bit)' },
  { id: 'gif', mimeType: 'image/gif', ext: 'gif', label: 'GIF Animado' },
  { id: 'apng', mimeType: 'image/apng', ext: 'png', label: 'APNG (PNG Animado)' },
  { id: 'webp-animation', mimeType: 'image/webp', ext: 'webp', label: 'WebP animado' },
  { id: 'animation-frames', mimeType: 'application/zip', ext: 'zip', label: 'Quadros da animação (ZIP)' },
  { id: 'svg', mimeType: 'image/svg+xml', ext: 'svg', label: 'SVG (Vetorizado)' },
  { id: 'pdf', mimeType: 'application/pdf', ext: 'pdf', label: 'PDF (Documento)' }
];

const LOCAL_RASTER_IDS = ['psd', 'dds', 'jxl', 'libheif', 'qoi', 'tga', 'tiff', 'ico', 'cur', 'ppm', 'pgm', 'pbm'];
export const LOCAL_RASTER_FORMATS = EXTENDED_CODEC_FORMATS.filter(({ id }) => LOCAL_RASTER_IDS.includes(id));

export const ANIMATION_OUTPUTS = new Set(['gif', 'apng', 'webp-animation', 'animation-frames']);
