import { emptyMap, tileKey, TREELINE, WORLD } from '@sherwood/shared';
import type { MapDocument } from '@sherwood/shared';
import { isometricProjection } from '@sherwood/world-renderer';

const size = {
  width: WORLD.width / WORLD.cell,
  height: WORLD.height / WORLD.cell,
  tileSize: 32,
} as const;
export const forestTileset = {
  assetId: '00000000-0000-4000-8000-000000000001',
  revision: 1,
};
export const forestTilesetKey = tileKey(forestTileset);
export const forestSheet = {
  width: 128, height: 64,
  metadata: { grid: { width: 32, height: 32, margin: 0, spacing: 0 } },
};
export const forestProjection = isometricProjection(size);

export function forestMap(): MapDocument {
  const map = emptyMap({ name: 'Claro', ...size });
  for (let y = 0; y < size.height; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      const cell = y * size.width + x;
      const path = y === size.height / 2 - 1 || y === size.height / 2;
      map.layers.ground[cell] = { ...forestTileset, frame: path ? 1 : 0 };
      const inTrees = TREELINE.some((tree) => x * WORLD.cell >= tree.x && x * WORLD.cell < tree.x + tree.width &&
        y * WORLD.cell >= tree.y && y * WORLD.cell < tree.y + tree.height);
      if (inTrees) {
        map.layers.collision[cell] = true;
        map.layers.upper[cell] = { ...forestTileset, frame: 6 };
      } else if (!path && (x * 19 + y * 31 + x * y * 7) % 17 === 0) {
        map.layers.detail[cell] = { ...forestTileset, frame: 4 };
      }
    }
  }
  return map;
}
