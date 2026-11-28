import { CHUNK_CELLS, frameRect, gridSize, tileKey } from '@sherwood/shared';
import type { AssetGrid, Jump, MapCell, MapDocument, Point, Tile } from '@sherwood/shared';
import type Phaser from 'phaser';
import type { isometricProjection } from './isometric-projection.js';
import { drawIsometricWalls } from './isometric-walls.js';

type Projection = ReturnType<typeof isometricProjection>;
type ProjectedTexture = { asset: { width: number; height: number; metadata: { grid: AssetGrid } }; image: HTMLImageElement };
type ViewBounds = Pick<Phaser.Geom.Rectangle, 'top' | 'right' | 'bottom' | 'left'>;
type DecorationChunk = ViewBounds & { images: Phaser.GameObjects.Image[]; visible: boolean };

function drawFloor(
  scene: Phaser.Scene, projection: Projection, key: string,
  draw: (context: CanvasRenderingContext2D) => void,
) {
  const surface = scene.textures.createCanvas(key, projection.width, projection.height);
  if (!surface) throw new Error('No se pudo crear la textura isométrica.');
  const { origin, halfWidth, halfHeight } = projection;
  const context = surface.getContext();
  context.imageSmoothingEnabled = false;
  context.setTransform(halfWidth, halfHeight, -halfWidth, halfHeight, origin.x, origin.y);
  draw(context);
  surface.refresh();
  // Coordinates supplied by draw are in cells, so one transform covers every tile.
  return scene.add.image(0, 0, key).setOrigin(0);
}

export function drawIsometricTerrain(
  scene: Phaser.Scene, map: MapDocument, textures: ReadonlyMap<string, ProjectedTexture>, projection: Projection, relief: boolean,
) {
  const { width, height } = map;
  const unit = projection.halfWidth;
  const sources = new Map([...textures].map(([key, { asset, image }]) =>
    [key, { image, grid: asset.metadata.grid, ...gridSize(asset.width, asset.height, asset.metadata.grid) }]));
  const frameOf = (tile: Tile) => {
    const key = tileKey(tile);
    const source = sources.get(key);
    if (!source || tile.frame >= source.columns * source.rows) return undefined;
    return { key, image: source.image, name: String(tile.frame), rect: frameRect(tile.frame, source.columns, source.grid) };
  };

  if (relief) {
    const right = projection.project(width, 0);
    const front = projection.project(width, height);
    const left = projection.project(0, height);
    const rim = scene.add.graphics();
    const side = (first: Point, last: Point, color: number) => {
      rim.fillStyle(color).fillPoints([first, last, { x: last.x, y: last.y + unit * 0.45 },
        { x: first.x, y: first.y + unit * 0.45 }], true);
    };
    side(left, front, 0x334639);
    side(front, right, 0x222f31);
  }

  function paint(context: CanvasRenderingContext2D, tiles: (Tile | null)[]) {
    tiles.forEach((tile, index) => {
      if (!tile) return;
      const x = index % width, y = Math.floor(index / width);
      const source = frameOf(tile);
      if (!source) {
        context.fillStyle = '#594451';
        context.fillRect(x, y, 1, 1);
        return;
      }
      const { rect, image } = source;
      context.drawImage(image, rect.x, rect.y, rect.width, rect.height, x, y, 1, 1);
    });
  }

  drawFloor(scene, projection, 'iso-floor', (context) => {
    context.fillStyle = '#25362b';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#2e4234';
    for (let y = 0; y < height; y += 1) {
      for (let x = y % 2; x < width; x += 2) context.fillRect(x, y, 1, 1);
    }
    paint(context, map.layers.ground);
    if (!relief) paint(context, map.layers.detail);
  });

  const actors = scene.add.layer().setDepth(1);
  const chunks = new Map<number, DecorationChunk>();
  const columns = Math.ceil(width / CHUNK_CELLS);
  function addToChunk({ x, y }: MapCell, bounds: ViewBounds, images: Phaser.GameObjects.Image[]) {
    const key = Math.floor(Math.min(height - 1, y) / CHUNK_CELLS) * columns + Math.floor(Math.min(width - 1, x) / CHUNK_CELLS);
    const chunk = chunks.get(key);
    if (chunk) {
      chunk.images.push(...images);
      chunk.left = Math.min(chunk.left, bounds.left);
      chunk.right = Math.max(chunk.right, bounds.right);
      chunk.top = Math.min(chunk.top, bounds.top);
      chunk.bottom = Math.max(chunk.bottom, bounds.bottom);
    } else {
      chunks.set(key, { ...bounds, images, visible: true });
    }
  }
  if (relief) {
    const standing = (tiles: (Tile | null)[], upper: boolean) => {
      tiles.forEach((tile, index) => {
        if (!tile) return;
        const frame = frameOf(tile);
        if (!frame) return;
        const x = index % width, y = Math.floor(index / width);
        const point = projection.center({ x, y });
        const sheet = scene.textures.exists(frame.key) ? scene.textures.get(frame.key) : scene.textures.addImage(frame.key, frame.image);
        if (!sheet) return;
        if (!sheet.has(frame.name)) sheet.add(frame.name, 0, frame.rect.x, frame.rect.y, frame.rect.width, frame.rect.height);
        const size = unit * (upper ? 1.75 : 0.95);
        const image = scene.add.image(point.x, point.y, frame.key, frame.name).setOrigin(0.5, 0.84)
          .setDisplaySize(size, size).setDepth(point.y * 4 + (upper ? 2 : 0));
        actors.add(image);
        const left = point.x - size / 2, right = point.x + size / 2;
        const top = point.y - size * 0.84, bottom = point.y + size * 0.16;
        addToChunk({ x, y }, { left, right, top, bottom }, [image]);
      });
    };
    standing(map.layers.detail, false);
    standing(map.layers.upper, true);
  } else if (map.layers.upper.some(Boolean)) {
    drawFloor(scene, projection, 'iso-upper', (context) => paint(context, map.layers.upper)).setDepth(2);
  }
  drawIsometricWalls(scene, map.walls ?? [], actors, projection, relief, frameOf, addToChunk);
  return {
    actors,
    cull(view: ViewBounds) {
      const margin = 2 * unit;
      for (const chunk of chunks.values()) {
        const visible = chunk.right >= view.left - margin && chunk.left <= view.right + margin &&
          chunk.bottom >= view.top - margin && chunk.top <= view.bottom + margin;
        if (visible === chunk.visible) continue;
        chunk.visible = visible;
        for (const image of chunk.images) image.setVisible(visible);
      }
    },
  };
}

export function createIsometricAvatar(
  scene: Phaser.Scene, actors: Phaser.GameObjects.Layer, projection: Projection, color: number, name?: string,
) {
  const shadow = scene.add.ellipse(0, -0.5, 14, 6, 0x0d1814, 0.6);
  const figure = scene.make.graphics({}, false);
  figure.fillStyle(0x1e222b).fillRect(-4, -7, 9, 7).fillRect(-5, -19, 10, 12);
  figure.fillStyle(0x57707b).fillRect(-5, -14, 10, 9);
  figure.fillStyle(0xb78b5f).fillRect(-3, -18, 7, 5);
  figure.fillStyle(color).fillRect(-5, -20, 11, 4).fillRect(-2, -11, 5, 2);
  figure.fillStyle(0x9eb0a0).fillRect(5, -12, 2, 8);
  figure.setY(10);
  const body = scene.add.container(0, -10, [figure]);
  const walker = scene.add.container(0, 0, [shadow, body]).setScale(projection.halfWidth / 24);
  let label: Phaser.GameObjects.Text | undefined;
  if (name) {
    label = scene.add.text(0, -24, name, {
      fontSize: '15px', color: '#fff4d6', stroke: '#122218', strokeThickness: 4,
    }).setOrigin(0.5, 1);
    walker.add(label);
  }
  actors.add(walker);
  return {
    walker,
    jump(kind: Jump['kind'] | undefined, progress: number) {
      const phase = kind ? Math.max(0, Math.min(1, progress)) : 0;
      const arc = 4 * phase * (1 - phase);
      const lift = arc * (kind === 'flip' ? 30 : 23);
      const turn = Math.max(0, Math.min(1, (phase - 0.12) / 0.76));
      body.setY(-10 - lift).setAngle(kind === 'flip' ? 360 * turn * turn * (3 - 2 * turn) : 0);
      shadow.setScale(1 - arc * 0.32).setAlpha(1 - arc * 0.45);
      label?.setY(-24 - lift);
    },
  };
}

export function drawIsometricMap(
  scene: Phaser.Scene, map: MapDocument, textures: ReadonlyMap<string, ProjectedTexture>, projection: Projection, relief: boolean,
) {
  const { actors } = drawIsometricTerrain(scene, map, textures, projection, relief);
  const { walker } = createIsometricAvatar(scene, actors, projection, 0xffdb8e);
  return {
    place(cell?: MapCell) {
      walker.setVisible(Boolean(cell));
      if (cell) {
        const point = projection.center(cell);
        walker.setPosition(point.x, point.y).setDepth(point.y * 4 + 1);
      }
    },
  };
}
