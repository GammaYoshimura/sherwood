import { frameRect, gridSize, TILE_LAYERS, tileKey } from '@sherwood/shared';
import type { MapDocument, StudioAsset } from '@sherwood/shared';
import type Phaser from 'phaser';

export { isometricMovement, isometricProjection } from './isometric-projection.js';
export { createIsometricAvatar, drawIsometricMap, drawIsometricTerrain } from './isometric-map.js';

export interface TilesetTexture {
  asset: StudioAsset;
  image: HTMLImageElement;
}

export function createMapLayers(scene: Phaser.Scene) {
  return {
    ground: scene.add.container().setDepth(0),
    detail: scene.add.container().setDepth(1),
    actors: scene.add.container().setDepth(2),
    upper: scene.add.container().setDepth(3),
  };
}

export function createWorldAvatar(scene: Phaser.Scene, x: number, y: number, radius: number, color: number, local: boolean, name?: string) {
  const dot = scene.add.circle(0, 0, radius, color).setStrokeStyle(3, local ? 0xffefbb : 0x25332b);
  const actor = scene.add.container(x, y, [dot]);
  if (name) {
    actor.add(scene.add.text(0, -19, name, {
      fontSize: '13px', color: '#ffffff', stroke: '#13241b', strokeThickness: 4,
    }).setOrigin(0.5, 1));
  }
  return actor;
}

export function drawTiledMap(
  layers: ReturnType<typeof createMapLayers>, map: MapDocument, textures: ReadonlyMap<string, TilesetTexture>,
) {
  const { scene } = layers.ground;
  const { width, height, tileSize } = map;
  const sheets = new Map<string, { texture: Phaser.Textures.Texture; columns: number; rows: number; grid: StudioAsset['metadata']['grid'] }>();
  for (const [key, { asset, image }] of textures) {
    const { grid } = asset.metadata;
    const { columns, rows } = gridSize(asset.width, asset.height, grid);
    const texture = scene.textures.addImage(key, image);
    if (texture && columns && rows) sheets.set(key, { texture, columns, rows, grid });
  }

  const ground = scene.make.graphics({}, false);
  ground.fillStyle(0x17221d).fillRect(0, 0, width * tileSize, height * tileSize);
  ground.fillStyle(0x1c2a23);
  for (let y = 0; y < height; y += 1) {
    for (let x = y % 2; x < width; x += 2) ground.fillRect(x * tileSize, y * tileSize, tileSize, tileSize);
  }
  layers.ground.add(ground);

  for (const layer of TILE_LAYERS) {
    for (const [index, tile] of map.layers[layer].entries()) {
      if (!tile) continue;
      const x = index % width * tileSize, y = Math.floor(index / width) * tileSize;
      const key = tileKey(tile);
      const sheet = sheets.get(key);
      if (!sheet || tile.frame >= sheet.columns * sheet.rows) {
        layers[layer].add(scene.add.rectangle(x, y, tileSize, tileSize, 0x594451).setOrigin(0));
        continue;
      }
      const name = String(tile.frame);
      if (!sheet.texture.has(name)) {
        const frame = frameRect(tile.frame, sheet.columns, sheet.grid);
        sheet.texture.add(name, 0, frame.x, frame.y, frame.width, frame.height);
      }
      layers[layer].add(scene.add.image(x, y, key, name).setOrigin(0).setDisplaySize(tileSize, tileSize));
    }
  }
  if (map.walls?.length) {
    const walls = scene.make.graphics({}, false).lineStyle(Math.max(2, tileSize / 8), 0xd3b697);
    for (const { x, y, axis } of map.walls) {
      walls.lineBetween(x * tileSize, y * tileSize,
        (x + Number(axis === 'x')) * tileSize, (y + Number(axis === 'y')) * tileSize);
    }
    layers.upper.add(walls);
  }
}
