export function rasterizeWallStrip(
  material: Uint8ClampedArray, faceWidth: number, faceHeight: number, slope: number, offset: number, width: number,
) {
  const height = Math.ceil(faceHeight + Math.abs(slope));
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let x = 0; x < width; x += 1) {
    const column = offset + x;
    const top = Math.round(Math.max(0, -slope) + slope * (column + 0.5) / faceWidth);
    for (let y = 0; y < faceHeight; y += 1) {
      const from = (y * faceWidth + column) * 4;
      const to = ((top + y) * width + x) * 4;
      pixels.set(material.subarray(from, from + 4), to);
    }
  }
  return { pixels, height };
}
