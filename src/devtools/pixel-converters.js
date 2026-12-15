/**
 * ASCII Art, Unicode Braille Art, and Embedded C uint8_t[] Header / JSON Pixel converters (Features 358–359).
 * Operates on ImageData-like objects ({ width, height, data: Uint8Array | Uint8ClampedArray }).
 */

const DEFAULT_ASCII_RAMP = '@%#*+=-:. ';

function sampleLuminance(imageData, x, y) {
  const cx = Math.min(imageData.width - 1, Math.max(0, Math.floor(x)));
  const cy = Math.min(imageData.height - 1, Math.max(0, Math.floor(y)));
  const idx = (cy * imageData.width + cx) * 4;
  const r = imageData.data[idx] ?? 0;
  const g = imageData.data[idx + 1] ?? 0;
  const b = imageData.data[idx + 2] ?? 0;
  const a = (imageData.data[idx + 3] ?? 255) / 255;
  // Composite over white when transparent, BT.709 luma
  const cr = r * a + 255 * (1 - a);
  const cg = g * a + 255 * (1 - a);
  const cb = b * a + 255 * (1 - a);
  return 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
}

/**
 * Convert RGBA ImageData to ASCII art string.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} imageData
 * @param {{ cols?: number, ramp?: string, invert?: boolean, aspectCorrection?: number }} [options]
 * @returns {string}
 */
export function imageDataToAscii(imageData, options = {}) {
  const {
    cols = 60,
    ramp = DEFAULT_ASCII_RAMP,
    invert = false,
    aspectCorrection = 0.5
  } = options;

  if (!imageData || imageData.width <= 0 || imageData.height <= 0) return '';

  const outCols = Math.max(1, Math.round(cols));
  const scaleX = imageData.width / outCols;
  const outRows = Math.max(1, Math.round((imageData.height / scaleX) * aspectCorrection));
  const scaleY = imageData.height / outRows;
  const chars = invert ? [...ramp].reverse().join('') : ramp;
  const lines = [];

  for (let row = 0; row < outRows; row++) {
    let line = '';
    for (let col = 0; col < outCols; col++) {
      const lum = sampleLuminance(imageData, (col + 0.5) * scaleX, (row + 0.5) * scaleY);
      const idx = Math.min(chars.length - 1, Math.floor((lum / 255) * chars.length));
      line += chars[idx];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

// Unicode Braille dot bit positions for a 2x4 cell (col 0..1, row 0..3)
const BRAILLE_MAP = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80]
];

/**
 * Convert RGBA ImageData to high-density Unicode Braille art (U+2800..U+28FF).
 * Each character encodes a 2x4 subpixel grid.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} imageData
 * @param {{ cols?: number, threshold?: number, invert?: boolean }} [options]
 * @returns {string}
 */
export function imageDataToBraille(imageData, options = {}) {
  const { cols = 40, threshold = 128, invert = false } = options;
  if (!imageData || imageData.width <= 0 || imageData.height <= 0) return '';

  const outCols = Math.max(1, Math.round(cols));
  const dotWidth = outCols * 2;
  const scale = imageData.width / dotWidth;
  const dotHeight = Math.max(4, Math.ceil(imageData.height / scale / 4) * 4);
  const outRows = dotHeight / 4;
  const lines = [];

  for (let cy = 0; cy < outRows; cy++) {
    let line = '';
    for (let cx = 0; cx < outCols; cx++) {
      let mask = 0;
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const sx = (cx * 2 + dx + 0.5) * scale;
          const sy = (cy * 4 + dy + 0.5) * scale;
          if (sx >= imageData.width || sy >= imageData.height) continue;
          const lum = sampleLuminance(imageData, sx, sy);
          const active = invert ? lum >= threshold : lum < threshold;
          if (active) mask |= BRAILLE_MAP[dy][dx];
        }
      }
      line += String.fromCodePoint(0x2800 + mask);
    }
    lines.push(line);
  }

  return lines.join('\n');
}

/**
 * Convert RGBA ImageData to a C header file (`const uint8_t ...[]`) for Arduino/ESP32/OLED displays (Feature 359).
 * Formats:
 * - 'mono': 1-bit monochrome packed horizontally (SSD1306 / GFX drawBitmap compatible)
 * - 'rgb565': 16-bit big-endian RGB565 (2 bytes/pixel, TFT_eSPI / ILI9341)
 * - 'rgb888': 24-bit RGB (3 bytes/pixel)
 * - 'rgba8888': 32-bit RGBA (4 bytes/pixel)
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} imageData
 * @param {{ name?: string, format?: 'mono'|'rgb565'|'rgb888'|'rgba8888', threshold?: number, progmem?: boolean }} [options]
 * @returns {{ header: string, bytes: Uint8Array, symbolName: string }}
 */
export function imageDataToCHeader(imageData, options = {}) {
  const {
    name = 'sprite_image',
    format = 'rgb565',
    threshold = 128,
    progmem = true
  } = options;

  const symbolName =
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^(\d)/, '_$1')
      .replace(/^_+|_+$/g, '') || 'sprite_image';

  const { width, height, data } = imageData;
  const outBytes = [];

  if (format === 'mono') {
    const bytesPerRow = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < width) {
            const lum = sampleLuminance(imageData, x, y);
            if (lum >= threshold) {
              byte |= 0x80 >> bit;
            }
          }
        }
        outBytes.push(byte);
      }
    }
  } else if (format === 'rgb565') {
    for (let i = 0; i < width * height * 4; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const rgb565 = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
      outBytes.push((rgb565 >> 8) & 0xff, rgb565 & 0xff);
    }
  } else if (format === 'rgb888') {
    for (let i = 0; i < width * height * 4; i += 4) {
      outBytes.push(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    }
  } else if (format === 'rgba8888') {
    for (let i = 0; i < width * height * 4; i += 4) {
      outBytes.push(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 255);
    }
  } else {
    throw new Error(`Formato C header desconhecido: ${format}`);
  }

  const bytes = new Uint8Array(outBytes);
  const rows = [];
  for (let i = 0; i < bytes.length; i += 12) {
    const slice = Array.from(bytes.subarray(i, i + 12))
      .map((b) => `0x${b.toString(16).padStart(2, '0')}`)
      .join(', ');
    rows.push(`  ${slice}`);
  }

  const upper = symbolName.toUpperCase();
  const progmemAttr = progmem ? ' PROGMEM' : '';
  const header = [
    `#ifndef ${upper}_H`,
    `#define ${upper}_H`,
    '',
    '#include <stdint.h>',
    ...(progmem ? ['#ifdef ARDUINO', '#include <avr/pgmspace.h>', '#else', '#define PROGMEM', '#endif'] : []),
    '',
    `#define ${upper}_WIDTH ${width}`,
    `#define ${upper}_HEIGHT ${height}`,
    `#define ${upper}_BYTES ${bytes.length}`,
    '',
    `// Format: ${format} (${width}x${height})`,
    `const uint8_t ${symbolName}[${bytes.length}]${progmemAttr} = {`,
    rows.join(',\n'),
    '};',
    '',
    `#endif // ${upper}_H`
  ].join('\n');

  return { header, bytes, symbolName };
}

/**
 * Convert RGBA ImageData into a compact JSON pixel representation.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} imageData
 */
export function imageDataToPixelJson(imageData) {
  const pixels = [];
  for (let i = 0; i < imageData.width * imageData.height * 4; i += 4) {
    pixels.push([
      imageData.data[i],
      imageData.data[i + 1],
      imageData.data[i + 2],
      imageData.data[i + 3]
    ]);
  }
  return {
    width: imageData.width,
    height: imageData.height,
    pixels
  };
}
