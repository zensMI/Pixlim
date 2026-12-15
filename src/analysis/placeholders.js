/**
 * Placeholder generators: BlurHash (encode/decode), ThumbHash (encode/decode), and LQIP SVG/RGBA.
 * 100% local ES Module, zero external dependencies.
 */

const BASE83_CHARS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

function encodeBase83(value, length) {
  let result = '';
  for (let i = 1; i <= length; i++) {
    const digit = Math.floor(value / Math.pow(83, length - i)) % 83;
    result += BASE83_CHARS[digit];
  }
  return result;
}

function decodeBase83(str) {
  let value = 0;
  for (let i = 0; i < str.length; i++) {
    const digit = BASE83_CHARS.indexOf(str[i]);
    if (digit === -1) throw new Error(`Invalid Base83 character: ${str[i]}`);
    value = value * 83 + digit;
  }
  return value;
}

function sRGBToLinear(value) {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearTosRGB(value) {
  const v = Math.max(0, Math.min(1, value));
  if (v <= 0.0031308) return Math.round(v * 12.92 * 255 + 0.5);
  return Math.round((1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255 + 0.5);
}

function signPow(val, exp) {
  return Math.sign(val) * Math.pow(Math.abs(val), exp);
}

/**
 * Encode an RGBA image into a BlurHash string.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {number} [componentX=4] 1..9
 * @param {number} [componentY=3] 1..9
 * @returns {string}
 */
export function encodeBlurHash(img, componentX = 4, componentY = 3) {
  if (componentX < 1 || componentX > 9 || componentY < 1 || componentY > 9) {
    throw new RangeError('BlurHash components must be between 1 and 9');
  }
  const { data, width, height } = img;
  if (!data || width <= 0 || height <= 0) {
    throw new RangeError('Image must have positive dimensions');
  }

  // Precompute linear RGB for fast inner loops
  const pixelCount = width * height;
  const linR = new Float32Array(pixelCount);
  const linG = new Float32Array(pixelCount);
  const linB = new Float32Array(pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    const idx = p * 4;
    linR[p] = sRGBToLinear(data[idx]);
    linG[p] = sRGBToLinear(data[idx + 1]);
    linB[p] = sRGBToLinear(data[idx + 2]);
  }

  const cosX = new Float32Array(componentX * width);
  for (let i = 0; i < componentX; i++) {
    for (let x = 0; x < width; x++) {
      cosX[i * width + x] = Math.cos((Math.PI * i * x) / width);
    }
  }
  const cosY = new Float32Array(componentY * height);
  for (let j = 0; j < componentY; j++) {
    for (let y = 0; y < height; y++) {
      cosY[j * height + y] = Math.cos((Math.PI * j * y) / height);
    }
  }

  const factors = [];
  for (let j = 0; j < componentY; j++) {
    for (let i = 0; i < componentX; i++) {
      const normalisation = i === 0 && j === 0 ? 1 : 2;
      let r = 0, g = 0, b = 0;
      for (let y = 0; y < height; y++) {
        const cy = cosY[j * height + y];
        const row = y * width;
        for (let x = 0; x < width; x++) {
          const basis = normalisation * cosX[i * width + x] * cy;
          const p = row + x;
          r += basis * linR[p];
          g += basis * linG[p];
          b += basis * linB[p];
        }
      }
      const scale = 1 / pixelCount;
      factors.push([r * scale, g * scale, b * scale]);
    }
  }

  const dc = factors[0];
  const ac = factors.slice(1);

  let hash = '';
  const sizeFlag = componentX - 1 + (componentY - 1) * 9;
  hash += encodeBase83(sizeFlag, 1);

  let maximumValue;
  if (ac.length > 0) {
    let actualMaxValue = 0;
    for (let k = 0; k < ac.length; k++) {
      actualMaxValue = Math.max(
        actualMaxValue,
        Math.abs(ac[k][0]),
        Math.abs(ac[k][1]),
        Math.abs(ac[k][2])
      );
    }
    const quantisedMaxValue = Math.max(0, Math.min(82, Math.floor(actualMaxValue * 166 - 0.5)));
    maximumValue = (quantisedMaxValue + 1) / 166;
    hash += encodeBase83(quantisedMaxValue, 1);
  } else {
    maximumValue = 1;
    hash += encodeBase83(0, 1);
  }

  const dcVal =
    (Math.min(255, linearTosRGB(dc[0])) << 16) +
    (Math.min(255, linearTosRGB(dc[1])) << 8) +
    Math.min(255, linearTosRGB(dc[2]));
  hash += encodeBase83(dcVal, 4);

  for (let k = 0; k < ac.length; k++) {
    const quantR = Math.max(0, Math.min(18, Math.floor(signPow(ac[k][0] / maximumValue, 0.5) * 9 + 9.5)));
    const quantG = Math.max(0, Math.min(18, Math.floor(signPow(ac[k][1] / maximumValue, 0.5) * 9 + 9.5)));
    const quantB = Math.max(0, Math.min(18, Math.floor(signPow(ac[k][2] / maximumValue, 0.5) * 9 + 9.5)));
    hash += encodeBase83(quantR * 19 * 19 + quantG * 19 + quantB, 2);
  }

  return hash;
}

/**
 * Decode a BlurHash string into an RGBA buffer.
 * @param {string} blurhash
 * @param {number} width
 * @param {number} height
 * @param {number} [punch=1]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function decodeBlurHash(blurhash, width, height, punch = 1) {
  if (!blurhash || blurhash.length < 6) {
    throw new Error('BlurHash string must be at least 6 characters');
  }
  const sizeFlag = decodeBase83(blurhash[0]);
  const numY = Math.floor(sizeFlag / 9) + 1;
  const numX = (sizeFlag % 9) + 1;

  if (blurhash.length !== 4 + 2 * numX * numY) {
    throw new Error('BlurHash length mismatch');
  }

  const quantisedMaxValue = decodeBase83(blurhash[1]);
  const maximumValue = ((quantisedMaxValue + 1) / 166) * punch;

  const colors = new Array(numX * numY);
  const dcVal = decodeBase83(blurhash.slice(2, 6));
  colors[0] = [
    sRGBToLinear(dcVal >> 16),
    sRGBToLinear((dcVal >> 8) & 255),
    sRGBToLinear(dcVal & 255)
  ];

  for (let i = 1; i < numX * numY; i++) {
    const acVal = decodeBase83(blurhash.slice(4 + i * 2, 6 + i * 2));
    const qR = Math.floor(acVal / (19 * 19));
    const qG = Math.floor(acVal / 19) % 19;
    const qB = acVal % 19;
    colors[i] = [
      signPow((qR - 9) / 9, 2.0) * maximumValue,
      signPow((qG - 9) / 9, 2.0) * maximumValue,
      signPow((qB - 9) / 9, 2.0) * maximumValue
    ];
  }

  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < numY; j++) {
        const cy = Math.cos((Math.PI * y * j) / height);
        for (let i = 0; i < numX; i++) {
          const basis = Math.cos((Math.PI * x * i) / width) * cy;
          const color = colors[i + j * numX];
          r += color[0] * basis;
          g += color[1] * basis;
          b += color[2] * basis;
        }
      }
      const idx = (y * width + x) * 4;
      pixels[idx] = Math.min(255, Math.max(0, linearTosRGB(r)));
      pixels[idx + 1] = Math.min(255, Math.max(0, linearTosRGB(g)));
      pixels[idx + 2] = Math.min(255, Math.max(0, linearTosRGB(b)));
      pixels[idx + 3] = 255;
    }
  }

  return { width, height, data: pixels };
}

/**
 * Downsample an RGBA image via box averaging to fit within maxDim.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {number} maxDim
 * @returns {{ data: Uint8ClampedArray, width: number, height: number }}
 */
function downsampleImage(img, maxDim) {
  const { data, width, height } = img;
  if (width <= maxDim && height <= maxDim) {
    return { width, height, data: new Uint8ClampedArray(data) };
  }
  const scale = maxDim / Math.max(width, height);
  const dstW = Math.max(1, Math.round(width * scale));
  const dstH = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = Math.floor((dy * height) / dstH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * height) / dstH));
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = Math.floor((dx * width) / dstW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * width) / dstW));
      let sr = 0, sg = 0, sb = 0, sa = 0, count = 0;
      for (let sy = sy0; sy < sy1 && sy < height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < width; sx++) {
          const idx = (sy * width + sx) * 4;
          sr += data[idx];
          sg += data[idx + 1];
          sb += data[idx + 2];
          sa += data[idx + 3];
          count++;
        }
      }
      const dIdx = (dy * dstW + dx) * 4;
      out[dIdx] = Math.round(sr / count);
      out[dIdx + 1] = Math.round(sg / count);
      out[dIdx + 2] = Math.round(sb / count);
      out[dIdx + 3] = Math.round(sa / count);
    }
  }
  return { width: dstW, height: dstH, data: out };
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Encode an RGBA image into a ThumbHash (compact binary & Base64 representation).
 * Automatically downsamples images larger than 100x100 before DCT encoding.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @returns {{ hash: Uint8Array, base64: string }}
 */
export function encodeThumbHash(img) {
  const resized = downsampleImage(img, 100);
  const { width: w, height: h, data: rgba } = resized;

  let avgR = 0, avgG = 0, avgB = 0, avgA = 0;
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const alpha = rgba[j + 3] / 255;
    avgR += (alpha / 255) * rgba[j];
    avgG += (alpha / 255) * rgba[j + 1];
    avgB += (alpha / 255) * rgba[j + 2];
    avgA += alpha;
  }
  if (avgA > 0) {
    avgR /= avgA;
    avgG /= avgA;
    avgB /= avgA;
  }

  const hasAlpha = avgA < w * h;
  const lLimit = hasAlpha ? 5 : 7;
  const lx = Math.max(1, Math.round((lLimit * w) / Math.max(w, h)));
  const ly = Math.max(1, Math.round((lLimit * h) / Math.max(w, h)));

  const l = new Float32Array(w * h);
  const p = new Float32Array(w * h);
  const q = new Float32Array(w * h);
  const a = new Float32Array(w * h);

  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const alpha = rgba[j + 3] / 255;
    const r = avgR * (1 - alpha) + (alpha / 255) * rgba[j];
    const g = avgG * (1 - alpha) + (alpha / 255) * rgba[j + 1];
    const b = avgB * (1 - alpha) + (alpha / 255) * rgba[j + 2];
    l[i] = (r + g + b) / 3;
    p[i] = (r + g) / 2 - b;
    q[i] = r - g;
    a[i] = alpha;
  }

  const encodeChannel = (channel, nx, ny) => {
    let dc = 0;
    const ac = [];
    let scale = 0;
    const fx = new Float32Array(w);
    for (let cy = 0; cy < ny; cy++) {
      for (let cx = 0; cx * ny < nx * (ny - cy); cx++) {
        let f = 0;
        for (let x = 0; x < w; x++) {
          fx[x] = Math.cos((Math.PI / w) * cx * (x + 0.5));
        }
        for (let y = 0; y < h; y++) {
          const fy = Math.cos((Math.PI / h) * cy * (y + 0.5));
          for (let x = 0; x < w; x++) {
            f += channel[x + y * w] * fx[x] * fy;
          }
        }
        f /= w * h;
        if (cx > 0 || cy > 0) {
          ac.push(f);
          scale = Math.max(scale, Math.abs(f));
        } else {
          dc = f;
        }
      }
    }
    if (scale > 0) {
      for (let i = 0; i < ac.length; i++) {
        ac[i] = 0.5 + (0.5 / scale) * ac[i];
      }
    }
    return [dc, ac, scale];
  };

  const [lDc, lAc, lScale] = encodeChannel(l, Math.max(3, lx), Math.max(3, ly));
  const [pDc, pAc, pScale] = encodeChannel(p, 3, 3);
  const [qDc, qAc, qScale] = encodeChannel(q, 3, 3);
  const [aDc, aAc, aScale] = hasAlpha ? encodeChannel(a, 5, 5) : [0, [], 0];

  const isLandscape = w > h;
  const header24 =
    Math.round(63 * lDc) |
    (Math.round(31.5 + 31.5 * pDc) << 6) |
    (Math.round(31.5 + 31.5 * qDc) << 12) |
    (Math.round(31 * lScale) << 18) |
    (hasAlpha ? 1 << 23 : 0);
  const header16 =
    (isLandscape ? ly : lx) |
    (Math.round(63 * pScale) << 3) |
    (Math.round(63 * qScale) << 9) |
    (isLandscape ? 1 << 15 : 0);

  const hash = [
    header24 & 255,
    (header24 >> 8) & 255,
    header24 >> 16,
    header16 & 255,
    header16 >> 8
  ];
  if (hasAlpha) {
    hash.push(Math.round(15 * aDc) | (Math.round(15 * aScale) << 4));
  }

  let acIndex = 0;
  const acStart = hasAlpha ? 6 : 5;
  for (const ac of hasAlpha ? [lAc, pAc, qAc, aAc] : [lAc, pAc, qAc]) {
    for (const f of ac) {
      const idx = acStart + (acIndex >> 1);
      hash[idx] = (hash[idx] ?? 0) | (Math.round(15 * f) << ((acIndex++ & 1) * 4));
    }
  }

  const outBytes = new Uint8Array(hash);
  return { hash: outBytes, base64: bytesToBase64(outBytes) };
}

/**
 * Decode a ThumbHash (Uint8Array or Base64 string) into an RGBA preview image.
 * @param {Uint8Array | string} input
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function decodeThumbHash(input) {
  const hash = typeof input === 'string' ? base64ToBytes(input) : input;
  if (!hash || hash.length < 5) {
    throw new Error('ThumbHash must be at least 5 bytes');
  }

  const header24 = hash[0] | (hash[1] << 8) | (hash[2] << 16);
  const header16 = hash[3] | (hash[4] << 8);
  const lDc = (header24 & 63) / 63;
  const pDc = ((header24 >> 6) & 63) / 31.5 - 1;
  const qDc = ((header24 >> 12) & 63) / 31.5 - 1;
  const lScale = ((header24 >> 18) & 31) / 31;
  const hasAlpha = (header24 >> 23) !== 0;
  const pScale = ((header16 >> 3) & 63) / 63;
  const qScale = ((header16 >> 9) & 63) / 63;
  const isLandscape = (header16 >> 15) !== 0;
  const lMax = hasAlpha ? 5 : 7;
  const lx = Math.max(3, isLandscape ? lMax : header16 & 7);
  const ly = Math.max(3, isLandscape ? header16 & 7 : lMax);
  const aDc = hasAlpha ? (hash[5] & 15) / 15 : 1;
  const aScale = hasAlpha ? (hash[5] >> 4) / 15 : 0;

  const acStart = hasAlpha ? 6 : 5;
  let acIndex = 0;
  const decodeChannel = (nx, ny, scale) => {
    const ac = [];
    for (let cy = 0; cy < ny; cy++) {
      for (let cx = cy ? 0 : 1; cx * ny < nx * (ny - cy); cx++) {
        const nibble = (hash[acStart + (acIndex >> 1)] >> ((acIndex++ & 1) * 4)) & 15;
        ac.push((nibble / 7.5 - 1) * scale);
      }
    }
    return ac;
  };

  const lAc = decodeChannel(lx, ly, lScale);
  const pAc = decodeChannel(3, 3, pScale * 1.25);
  const qAc = decodeChannel(3, 3, qScale * 1.25);
  const aAc = hasAlpha ? decodeChannel(5, 5, aScale) : [];

  const ratio = lx / ly;
  const w = Math.round(ratio > 1 ? 32 : 32 * ratio);
  const h = Math.round(ratio > 1 ? 32 / ratio : 32);
  const rgba = new Uint8ClampedArray(w * h * 4);
  const fx = new Float32Array(Math.max(lx, hasAlpha ? 5 : 3));
  const fy = new Float32Array(Math.max(ly, hasAlpha ? 5 : 3));

  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let l = lDc, p = pDc, q = qDc, a = aDc;

      for (let cx = 0, n = fx.length; cx < n; cx++) {
        fx[cx] = Math.cos((Math.PI / w) * (x + 0.5) * cx);
      }
      for (let cy = 0, n = fy.length; cy < n; cy++) {
        fy[cy] = Math.cos((Math.PI / h) * (y + 0.5) * cy);
      }

      for (let cy = 0, j = 0; cy < ly; cy++) {
        for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx * ly < lx * (ly - cy); cx++, j++) {
          l += lAc[j] * fx[cx] * fy2;
        }
      }

      for (let cy = 0, j = 0; cy < 3; cy++) {
        for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx < 3 - cy; cx++, j++) {
          const f = fx[cx] * fy2;
          p += pAc[j] * f;
          q += qAc[j] * f;
        }
      }

      if (hasAlpha) {
        for (let cy = 0, j = 0; cy < 5; cy++) {
          for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx < 5 - cy; cx++, j++) {
            a += aAc[j] * fx[cx] * fy2;
          }
        }
      }

      const b = l - (2 / 3) * p;
      const r = (3 * l - b + q) / 2;
      const g = r - q;
      rgba[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
      rgba[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      rgba[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      rgba[i + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }

  return { width: w, height: h, data: rgba };
}

/**
 * Generate a Low-Quality Image Placeholder (LQIP) with downsampled RGBA buffer and blurred SVG Data URI.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{ targetSize?: number, blurStdDev?: number }} [options]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray, svgDataUri: string, cssBackground: string }}
 */
export function generateLQIP(img, options = {}) {
  const targetSize = Math.max(4, Math.min(32, options.targetSize ?? 12));
  const blurStdDev = options.blurStdDev ?? 1.2;
  const tiny = downsampleImage(img, targetSize);
  const { width, height, data } = tiny;

  const rects = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = Math.round((data[idx + 3] / 255) * 100) / 100;
      const fill = `rgb(${r},${g},${b})`;
      const opacityAttr = a < 1 ? ` fill-opacity="${a}"` : '';
      rects.push(`<rect x="${x}" y="${y}" width="1.1" height="1.1" fill="${fill}"${opacityAttr}/>`);
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><filter id="b" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blurStdDev}"/><feComponentTransfer><feFuncA type="discrete" tableValues="1 1"/></feComponentTransfer></filter><g filter="url(#b)">${rects.join('')}</g></svg>`;
  const svgDataUri = `data:image/svg+xml;base64,${bytesToBase64(new TextEncoder().encode(svg))}`;

  return {
    width,
    height,
    data,
    svgDataUri,
    cssBackground: `background-image: url("${svgDataUri}"); background-size: cover;`
  };
}
