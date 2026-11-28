import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rasterizeWallStrip } from '../dist/wall-face.js';

test('las caras conservan la pendiente y el material al dividirse para ordenar la profundidad', () => {
  const width = 8;
  const faceHeight = 3;
  const material = new Uint8ClampedArray(width * faceHeight * 4);
  for (let y = 0; y < faceHeight; y += 1) {
    for (let x = 0; x < width; x += 1) material.set([10 + x, 20 + y, 30, 255], (y * width + x) * 4);
  }

  for (const slope of [4, -4]) {
    const stripWidth = 2;
    const starts = [];
    for (let offset = 0; offset < width; offset += stripWidth) {
      const { pixels, height } = rasterizeWallStrip(material, width, faceHeight, slope, offset, stripWidth);
      for (let x = 0; x < stripWidth; x += 1) {
        const visible = [];
        for (let y = 0; y < height; y += 1) {
          const pixel = pixels.slice((y * stripWidth + x) * 4, (y * stripWidth + x + 1) * 4);
          if (pixel[3]) visible.push({ y, pixel: [...pixel] });
        }
        starts.push(visible[0].y);
        assert.deepEqual(visible.map(({ pixel }) => pixel), Array.from({ length: faceHeight }, (_, row) =>
          [10 + offset + x, 20 + row, 30, 255]));
      }
    }
    assert.deepEqual(starts, slope > 0 ? [0, 1, 1, 2, 2, 3, 3, 4] : [4, 3, 3, 2, 2, 1, 1, 0]);
  }
});
