import { CHUNK_CELLS, frameRect, gridSize, tileKey } from '@sherwood/shared';
import type { AssetGrid, Jump, MapCell, MapDocument, Point, Tile } from '@sherwood/shared';
import type Phaser from 'phaser';
import type { isometricProjection } from './isometric-projection.js';
import { drawIsometricWalls } from './isometric-walls.js';

type Projection = ReturnType<typeof isometricProjection>;
type ProjectedTexture = { asset: { width: number; height: number; metadata: { grid: AssetGrid } }; image: HTMLImageElement };
type ViewBounds = Pick<Phaser.Geom.Rectangle, 'top' | 'right' | 'bottom' | 'left'>;
type DecorationChunk = {
  x0: number; y0: number; x1: number; y1: number;
  bounds: ViewBounds; walls: NonNullable<MapDocument['walls']>; images: Phaser.GameObjects.Image[]; visible: boolean;
  floor?: Phaser.GameObjects.Image; floorKey?: string;
};
let terrainSequence = 0;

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

  if (!relief) drawFloor(scene, projection, 'iso-floor', (context) => {
    context.fillStyle = '#25362b';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#2e4234';
    for (let y = 0; y < height; y += 1) {
      for (let x = y % 2; x < width; x += 2) context.fillRect(x, y, 1, 1);
    }
    paint(context, map.layers.ground);
    paint(context, map.layers.detail);
  });

  const actors = scene.add.layer().setDepth(1);
  const terrainId = terrainSequence++;
  const chunks = new Map<number, DecorationChunk>();
  const columns = Math.ceil(width / CHUNK_CELLS);
  function getChunk(x: number, y: number) {
    const cx = Math.max(0, Math.min(columns - 1, Math.floor(x / CHUNK_CELLS)));
    const rows = Math.ceil(height / CHUNK_CELLS);
    const cy = Math.max(0, Math.min(rows - 1, Math.floor(y / CHUNK_CELLS)));
    const key = cy * columns + cx;
    let chunk = chunks.get(key);
    if (!chunk) {
      const x0 = cx * CHUNK_CELLS, y0 = cy * CHUNK_CELLS;
      const x1 = Math.min(width, x0 + CHUNK_CELLS), y1 = Math.min(height, y0 + CHUNK_CELLS);
      const corners = [projection.project(x0, y0), projection.project(x1, y0), projection.project(x0, y1), projection.project(x1, y1)];
      const bounds = {
        left: Math.min(...corners.map((point) => point.x)), right: Math.max(...corners.map((point) => point.x)),
        top: Math.min(...corners.map((point) => point.y)), bottom: Math.max(...corners.map((point) => point.y)),
      };
      chunk = { x0, y0, x1, y1, bounds, walls: [], images: [], visible: false };
      chunks.set(key, chunk);
    }
    return chunk;
  }
  if (relief) {
    for (const wall of map.walls ?? []) {
      const chunk = getChunk(wall.x, wall.y);
      chunk.walls.push(wall);
    }
    for (let y = 0; y < height; y += CHUNK_CELLS) for (let x = 0; x < width; x += CHUNK_CELLS) getChunk(x, y);
  } else if (map.layers.upper.some(Boolean)) {
    drawFloor(scene, projection, 'iso-upper', (context) => paint(context, map.layers.upper)).setDepth(2);
  }
  scene.events.once('shutdown', () => {
    for (const chunk of chunks.values()) {
      chunk.floor?.destroy();
      if (chunk.floorKey) scene.textures.remove(chunk.floorKey);
      chunk.floorKey = undefined;
    }
  });
  if (!relief) drawIsometricWalls(scene, map.walls ?? [], actors, projection, false, frameOf, () => undefined);
  function mountChunk(chunk: DecorationChunk) {
    if (!relief) return;
    const key = `iso-ground-${terrainId}-${chunk.x0}-${chunk.y0}`;
    const { bounds } = chunk;
    const surface = scene.textures.createCanvas(key, Math.ceil(bounds.right - bounds.left), Math.ceil(bounds.bottom - bounds.top));
    if (!surface) throw new Error('No se pudo crear el terreno.');
    const context = surface.getContext();
    context.imageSmoothingEnabled = false;
    context.setTransform(projection.halfWidth, projection.halfHeight, -projection.halfWidth, projection.halfHeight,
      projection.origin.x - bounds.left, projection.origin.y - bounds.top);
    for (let y = chunk.y0; y < chunk.y1; y += 1) for (let x = chunk.x0; x < chunk.x1; x += 1) {
      context.fillStyle = (x + y) % 2 === 0 ? '#2e4234' : '#25362b';
      context.fillRect(x, y, 1, 1);
      const tile = map.layers.ground[y * width + x];
      if (!tile) continue;
      const source = frameOf(tile);
      if (!source) {
        context.fillStyle = '#594451';
        context.fillRect(x, y, 1, 1);
      } else {
        const { rect, image } = source;
        context.drawImage(image, rect.x, rect.y, rect.width, rect.height, x, y, 1, 1);
      }
    }
    surface.refresh();
    chunk.floorKey = key;
    chunk.floor = scene.add.image(bounds.left, bounds.top, key).setOrigin(0).setDepth(0);
    const addTile = (tile: Tile | null, x: number, y: number, upper: boolean) => {
      if (!tile) return;
      const frame = frameOf(tile);
      if (!frame) return;
      const point = projection.center({ x, y });
      const sheet = scene.textures.exists(frame.key) ? scene.textures.get(frame.key) : scene.textures.addImage(frame.key, frame.image);
      if (!sheet) return;
      if (!sheet.has(frame.name)) sheet.add(frame.name, 0, frame.rect.x, frame.rect.y, frame.rect.width, frame.rect.height);
      const size = unit * (upper ? 1.75 : 0.95);
      const image = scene.add.image(point.x, point.y, frame.key, frame.name).setOrigin(0.5, 0.84)
        .setDisplaySize(size, size).setDepth(point.y * 4 + (upper ? 2 : 0));
      actors.add(image);
      chunk.images.push(image);
    };
    chunk.images = [];
    for (let y = chunk.y0; y < chunk.y1; y += 1) for (let x = chunk.x0; x < chunk.x1; x += 1) {
      const index = y * width + x;
      addTile(map.layers.detail[index] ?? null, x, y, false);
      addTile(map.layers.upper[index] ?? null, x, y, true);
    }
    const beforeWalls = actors.list.length;
    drawIsometricWalls(scene, chunk.walls, actors, projection, true, frameOf, () => undefined);
    chunk.images.push(...(actors.list.slice(beforeWalls) as Phaser.GameObjects.Image[]));
  }
  return {
    actors,
    cull(view: ViewBounds) {
      const margin = 2 * unit;
      for (const chunk of chunks.values()) {
        const { bounds } = chunk;
        const visible = bounds.right >= view.left - margin && bounds.left <= view.right + margin &&
          bounds.bottom >= view.top - margin && bounds.top <= view.bottom + margin;
        if (visible === chunk.visible) continue;
        chunk.visible = visible;
        if (visible) {
          mountChunk(chunk);
        } else {
          for (const image of chunk.images) image.destroy();
          chunk.images = [];
          chunk.floor?.destroy();
          chunk.floor = undefined;
          if (chunk.floorKey) scene.textures.remove(chunk.floorKey);
          chunk.floorKey = undefined;
        }
      }
    },
  };
}

export function createIsometricAvatar(
  scene: Phaser.Scene, actors: Phaser.GameObjects.Layer, projection: Projection, color: number, name?: string, spriteKey?: string,
) {
  const shadow = scene.add.ellipse(0, -0.5, 14, 6, 0x0d1814, 0.6);
  const sprite = spriteKey && scene.textures.exists(spriteKey) ? scene.add.sprite(0, 0, spriteKey, 0).setOrigin(0.5, 0.87).setScale(0.064) : undefined;
  const figure = sprite ?? scene.make.graphics({}, false);
  if (!sprite && 'fillStyle' in figure) {
    figure.fillStyle(0x1e222b).fillRect(-4, -7, 9, 7).fillRect(-5, -19, 10, 12);
    figure.fillStyle(0x57707b).fillRect(-5, -14, 10, 9);
    figure.fillStyle(0xb78b5f).fillRect(-3, -18, 7, 5);
    figure.fillStyle(color).fillRect(-5, -20, 11, 4).fillRect(-2, -11, 5, 2);
    figure.fillStyle(0x9eb0a0).fillRect(5, -12, 2, 8);
    figure.setY(10);
  }
  // Rotate around the torso during a somersault; the foot-anchored sprite is offset inside it.
  const baseY = sprite ? -18 : -10;
  if (sprite) sprite.setY(18);
  const labelY = sprite ? -40 : -24;
  const body = scene.add.container(0, baseY, [figure]);
  const walker = scene.add.container(0, 0, [shadow, body]).setScale(projection.halfWidth / 24);
  let label: Phaser.GameObjects.Text | undefined;
  if (name) {
    label = scene.add.text(0, labelY, name, {
      fontSize: '15px', color: '#fff4d6', stroke: '#122218', strokeThickness: 4,
    }).setOrigin(0.5, 1);
    walker.add(label);
  }
  actors.add(walker);
  let facing = 0;
  return {
    walker,
    move(moving: boolean, screenX: number, screenY: number, time: number) {
      if (!sprite) return;
      if (moving) {
        facing = Math.abs(screenX) > Math.abs(screenY) * 1.25 ? (screenX > 0 ? 1 : 3) : (screenY < 0 ? 2 : 0);
      }
      const directional = facing !== 0 && scene.textures.exists('player-directions');
      const key = directional ? 'player-directions' : spriteKey!;
      if (sprite.texture.key !== key) sprite.setTexture(key);
      sprite.setFrame(directional ? facing : moving ? [1, 0, 3, 2][Math.floor(time / 160) % 4]! : 0);
      sprite.setFlipX(false);
      sprite.setY(18 + (moving && directional ? Math.sin(time / 110) * 0.8 : 0));
    },
    jump(kind: Jump['kind'] | undefined, progress: number) {
      const phase = kind ? Math.max(0, Math.min(1, progress)) : 0;
      const arc = 4 * phase * (1 - phase);
      const lift = arc * (kind === 'flip' ? 30 : 23);
      const turn = Math.max(0, Math.min(1, (phase - 0.12) / 0.76));
      body.setY(baseY - lift).setAngle(kind === 'flip' ? 360 * turn * turn * (3 - 2 * turn) : 0);
      shadow.setScale(1 - arc * 0.32).setAlpha(1 - arc * 0.45);
      label?.setY(labelY - lift);
    },
  };
}

export function drawIsometricMap(
  scene: Phaser.Scene, map: MapDocument, textures: ReadonlyMap<string, ProjectedTexture>, projection: Projection, relief: boolean,
) {
  const terrain = drawIsometricTerrain(scene, map, textures, projection, relief);
  terrain.cull({ left: 0, top: 0, right: projection.width, bottom: projection.height });
  const { actors } = terrain;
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
