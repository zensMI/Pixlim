/**
 * Parse EXIF Orientation tag (0x0112) from a JPEG ArrayBuffer.
 * Returns 1 (normal) if not found or not a JPEG.
 * Orientation values:
 * 1: Normal, 2: Flip H, 3: 180, 4: Flip V,
 * 5: Transpose, 6: 90 CW, 7: Transverse, 8: 90 CCW
 * @param {ArrayBuffer} buffer
 * @returns {number}
 */
export function readExifOrientation(buffer) {
  if (!buffer || buffer.byteLength < 12) return 1;
  const view = new DataView(buffer);

  // Check JPEG SOI marker (0xFFD8)
  if (view.getUint16(0, false) !== 0xffd8) return 1;

  let offset = 2;
  const length = view.byteLength;

  while (offset + 4 <= length) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    if (marker === 0xffe1) {
      // APP1 marker
      if (offset + 8 > length) return 1;
      // Check "Exif\0\0"
      if (view.getUint32(offset + 2, false) !== 0x45786966) return 1;

      const tiffStart = offset + 8;
      if (tiffStart + 8 > length) return 1;

      const endianTag = view.getUint16(tiffStart, false);
      const little = endianTag === 0x4949; // 'II'
      if (!little && endianTag !== 0x4d4d) return 1;

      const firstIfdOffset = view.getUint32(tiffStart + 4, little);
      const ifdStart = tiffStart + firstIfdOffset;
      if (ifdStart + 2 > length) return 1;

      const entries = view.getUint16(ifdStart, little);
      for (let i = 0; i < entries; i++) {
        const entryOffset = ifdStart + 2 + i * 12;
        if (entryOffset + 12 > length) break;
        const tag = view.getUint16(entryOffset, little);
        if (tag === 0x0112) {
          return view.getUint16(entryOffset + 8, little) || 1;
        }
      }
      return 1;
    }

    if ((marker & 0xff00) !== 0xff00) break;
    const segLen = view.getUint16(offset, false);
    if (segLen < 2) break;
    offset += segLen;
  }

  return 1;
}

/**
 * Compute canvas transform & target dimensions for a given EXIF orientation.
 * @param {number} width
 * @param {number} height
 * @param {number} orientation
 * @returns {{ width: number, height: number, applyTransform: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number) => void }}
 */
export function getOrientationTransform(width, height, orientation = 1) {
  const swapped = orientation >= 5 && orientation <= 8;
  return {
    width: swapped ? height : width,
    height: swapped ? width : height,
    applyTransform(ctx, w, h) {
      switch (orientation) {
        case 2:
          ctx.transform(-1, 0, 0, 1, w, 0);
          break;
        case 3:
          ctx.transform(-1, 0, 0, -1, w, h);
          break;
        case 4:
          ctx.transform(1, 0, 0, -1, 0, h);
          break;
        case 5:
          ctx.transform(0, 1, 1, 0, 0, 0);
          break;
        case 6:
          ctx.transform(0, 1, -1, 0, h, 0);
          break;
        case 7:
          ctx.transform(0, -1, -1, 0, h, w);
          break;
        case 8:
          ctx.transform(0, -1, 1, 0, 0, w);
          break;
        default:
          break;
      }
    }
  };
}
