import type { MapWall, Tile } from '@sherwood/shared';
import type Phaser from 'phaser';
import type { isometricProjection } from './isometric-projection.js';
import { rasterizeWallStrip } from './wall-face.js';

type Projection = ReturnType<typeof isometricProjection>;
type WallMaterial = {
  key: string;
  name: string;
  image: HTMLImageElement;
  rect: { x: number; y: number; width: number; height: number };
};
type Bounds = { left: number; top: number; right: number; bottom: number };
type Strip = { offset: number; width: number; key: string };

export function drawIsometricWalls(
  scene: Phaser.Scene, walls: readonly MapWall[], layer: Phaser.GameObjects.Layer, projection: Projection, relief: boolean,
  material: (tile: Tile) => WallMaterial | undefined,
  onDraw: (wall: MapWall, bounds: Bounds, images: Phaser.GameObjects.Image[]) => void,
) {
  const width = projection.halfWidth;
  const faces = new Map<string, Strip[]>();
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
    let strips = faces.get(key);
    if (!strips) {
      strips = paintStrips(scene, key, width, rise, slope, source || undefined);
      faces.set(key, strips);
    }
    const images = [];
    for (const { offset, width: stripWidth, key } of strips) {
      // Depth follows the foot of each strip so a character can pass in front of either end.
      const foot = left.y + slope * (offset + stripWidth / 2) / width;
      const strip = scene.add.image(left.x + offset, top, key).setOrigin(0).setDepth(foot * 4 + 1.25);
      layer.add(strip);
      images.push(strip);
    }
    onDraw(wall, { left: left.x, right: right.x, top, bottom: Math.max(left.y, right.y) }, images);
  }
}

function paintStrips(scene: Phaser.Scene, key: string, width: number, rise: number, slope: number, source?: WallMaterial) {
  const face = document.createElement('canvas');
  face.width = width;
  face.height = rise;
  const context = face.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  context.imageSmoothingEnabled = false;
  context.fillStyle = slope > 0 ? '#887f70' : '#615c53';
  context.fillRect(0, 0, width, rise);
  if (source) {
    const { rect, image } = source;
    context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, width, rise);
    if (slope < 0) {
      context.fillStyle = '#22282d35';
      context.fillRect(0, 0, width, rise);
    }
  } else {
    context.fillStyle = slope > 0 ? '#5d564e' : '#42413d';
    for (let row = 0; row < 4; row += 1) {
      const y = Math.round(row * rise / 4);
      if (row) context.fillRect(0, y, width, 1);
      for (let column = row % 2 ? 1 / 6 : 1 / 3; column < 1; column += 1 / 3) {
        context.fillRect(Math.round(column * width), y, 1, Math.ceil(rise / 4));
      }
    }
  }
  context.fillStyle = slope > 0 ? '#dfcbb1' : '#b5a58f';
  context.fillRect(0, 0, width, 2);

  // Build the slope in the pixels before uploading the texture to either renderer.
  const material = context.getImageData(0, 0, width, rise).data;
  const strips: Strip[] = [];
  const stride = Math.ceil(width / 4);
  for (let offset = 0; offset < width; offset += stride) {
    const stripWidth = Math.min(stride, width - offset);
    const stripKey = `${key}/${offset}`;
    const { pixels, height } = rasterizeWallStrip(material, width, rise, slope, offset, stripWidth);
    const texture = scene.textures.createCanvas(stripKey, stripWidth, height);
    if (!texture) continue;
    texture.getContext().putImageData(new ImageData(pixels, stripWidth, height), 0, 0);
    texture.refresh();
    strips.push({ offset, width: stripWidth, key: stripKey });
  }
  return strips;
}
