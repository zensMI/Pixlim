const MAX_RASTER_PIXELS = 48_000_000;

export function checkedPixelCount(width, height, maxPixels = MAX_RASTER_PIXELS) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width * height > maxPixels) {
    throw new Error('Dimensões da imagem inválidas ou acima do limite de decodificação.');
  }
  return width * height;
}
