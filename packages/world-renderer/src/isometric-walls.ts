import type { MapWall, Tile } from '@sherwood/shared';
import type Phaser from 'phaser';
import type { isometricProjection } from './isometric-projection.js';

type Projection = ReturnType<typeof isometricProjection>;
type WallMaterial = {
  key: string;
  name: string;
  image: HTMLImageElement;
  rect: { x: number; y: number; width: number; height: number };
};
type Bounds = { left: number; top: number; right: number; bottom: number };

export function drawIsometricWalls(
  scene: Phaser.Scene, walls: readonly MapWall[], layer: Phaser.GameObjects.Layer, projection: Projection, relief: boolean,
  material: (tile: Tile) => WallMaterial | undefined,
  onDraw: (wall: MapWall, bounds: Bounds, images: Phaser.GameObjects.Image[]) => void,
) {
  const width = projection.halfWidth;
  const stride = Math.ceil(width / 4);
  const plan = relief || !walls.length ? undefined : scene.add.graphics().setDepth(0.35).lineStyle(3, 0xb9ad94);
  for (const wall of walls) {
    const { x, y, axis, height, tile } = wall;
    const horizontal = axis === 'x';
    const left = projection.project(x, y + Number(!horizontal));
    const right = projection.project(x + Number(horizontal), y);
    if (!relief) {
      plan?.lineBetween(left.x, left.y, right.x, right.y);
      continue;
    }
    const rise = Math.round(width * height * 0.56);
    const slope = right.y - left.y;
    const source = tile && material(tile);
    const key = `iso-wall/${axis}/${height}/${source ? source.key + '/' + source.name : 'stone'}`;
    const top = Math.min(left.y, right.y) - rise;
    const sheet = scene.textures.exists(key) ? scene.textures.get(key)
      : paintFace(scene, key, width, rise, slope, source || undefined);
    if (!sheet) continue;
    const images = [];
    for (let offset = 0; offset < width; offset += stride) {
      const frameWidth = Math.min(stride, width - offset);
      const frame = String(offset);
      if (!sheet.has(frame)) sheet.add(frame, 0, offset, 0, frameWidth, Math.ceil(rise + Math.abs(slope)));
      // Depth follows the foot of each strip so a character can pass in front of either end.
      const foot = left.y + slope * (offset + frameWidth / 2) / width;
      const strip = scene.add.image(left.x + offset, top, key, frame).setOrigin(0).setDepth(foot * 4 + 1.25);
      layer.add(strip);
      images.push(strip);
    }
    onDraw(wall, { left: left.x, right: right.x, top, bottom: Math.max(left.y, right.y) }, images);
  }
}

function paintFace(scene: Phaser.Scene, key: string, width: number, rise: number, slope: number, source?: WallMaterial) {
  const texture = scene.textures.createCanvas(key, width, Math.ceil(rise + Math.abs(slope)));
  if (!texture) return undefined;
  const context = texture.getContext();
  context.imageSmoothingEnabled = false;
  context.setTransform(width, slope, 0, rise, 0, Math.max(0, -slope));
  context.fillStyle = slope > 0 ? '#887f70' : '#615c53';
  context.fillRect(0, 0, 1, 1);
  if (source) {
    const { rect, image } = source;
    context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, 1, 1);
    if (slope < 0) {
      context.fillStyle = '#22282d35';
      context.fillRect(0, 0, 1, 1);
    }
  } else {
    context.fillStyle = slope > 0 ? '#5d564e' : '#42413d';
    const mortar = 1 / rise;
    for (let row = 0; row < 4; row += 1) {
      if (row) context.fillRect(0, row / 4, 1, mortar);
      for (let column = row % 2 ? 1 / 6 : 1 / 3; column < 1; column += 1 / 3) {
        context.fillRect(column, row / 4, 1 / width, 1 / 4);
      }
    }
  }
  context.fillStyle = slope > 0 ? '#dfcbb1' : '#b5a58f';
  context.fillRect(0, 0, 1, 1.5 / rise);
  texture.refresh();
  return texture;
}
