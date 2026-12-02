import { z } from 'zod';
import { studioRevision } from './studio.js';

export const TILE_LAYERS = ['ground', 'detail', 'upper'] as const;
export const ZONE_KINDS = ['sanctuary', 'pvp', 'transition'] as const;
export const PORTAL_DIRECTIONS = ['north', 'east', 'south', 'west'] as const;
export const MAX_MAP_SIDE = 256;
export const MAX_WORLD_MAP_SIDE = 1024;
export const MAP_CHUNK_CELLS = 16;
export const MAX_MAP_CHUNKS_PER_AXIS = Math.ceil(MAX_WORLD_MAP_SIDE / MAP_CHUNK_CELLS);
export const MAP_TILE_SIZES = [16, 32, 64] as const;

const cellIndex = z.int().min(0).max(MAX_MAP_SIDE - 1);
const worldCellIndex = z.int().min(0).max(MAX_WORLD_MAP_SIDE - 1);
const size = z.int().min(1).max(MAX_MAP_SIDE);
const cell = z.object({ x: cellIndex, y: cellIndex });
const tile = z.object({ assetId: z.uuid(), revision: studioRevision, frame: z.int().min(0).max(4095) });
const vertex = z.int().min(0).max(MAX_MAP_SIDE);
const wall = z.object({
  x: vertex, y: vertex, axis: z.enum(['x', 'y']),
  height: z.union([z.literal(1), z.literal(2), z.literal(3)]), tile: tile.nullable(),
});
const tileLayer = z.array(tile.nullable()).max(MAX_MAP_SIDE ** 2);
const chunkVertex = z.int().min(0).max(MAP_CHUNK_CELLS);
const chunkTileLayer = z.array(tile.nullable()).max(MAP_CHUNK_CELLS ** 2);
const chunkWall = z.object({
  x: chunkVertex, y: chunkVertex, axis: z.enum(['x', 'y']),
  height: z.union([z.literal(1), z.literal(2), z.literal(3)]), tile: tile.nullable(),
});
const chunkCell = z.object({ x: z.int().min(0).max(MAP_CHUNK_CELLS - 1), y: z.int().min(0).max(MAP_CHUNK_CELLS - 1) });
const chunkZone = chunkCell.extend({
  width: z.int().min(1).max(MAP_CHUNK_CELLS), height: z.int().min(1).max(MAP_CHUNK_CELLS),
  kind: z.enum(ZONE_KINDS), priority: z.int().min(0).max(99), id: z.uuid().optional(), name: z.string().trim().max(100).optional(),
});
const chunkPortal = chunkCell.extend({
  targetMapId: z.uuid(), targetX: worldCellIndex, targetY: worldCellIndex, facing: z.enum(PORTAL_DIRECTIONS),
});
const chunkNpcSpawn = chunkCell.extend({
  npcId: z.uuid(), respawnSeconds: z.int().min(0).max(86400), maxAlive: z.int().min(1).max(100),
  patrol: z.array(z.object({ x: worldCellIndex, y: worldCellIndex })).max(32),
});
const zone = cell.extend({
  width: size, height: size, kind: z.enum(ZONE_KINDS), priority: z.int().min(0).max(99),
  id: z.uuid().optional(), name: z.string().trim().max(100).optional(),
});
const portal = cell.extend({ targetMapId: z.uuid(), targetX: cellIndex, targetY: cellIndex, facing: z.enum(PORTAL_DIRECTIONS) });
const npcSpawn = cell.extend({
  npcId: z.uuid(), respawnSeconds: z.int().min(0).max(86400), maxAlive: z.int().min(1).max(100),
  patrol: z.array(cell).max(32),
});

export const mapCreate = z.object({
  name: z.string().trim().min(1).max(100),
  width: size,
  height: size,
  tileSize: z.union([z.literal(16), z.literal(32), z.literal(64)]),
});

export const mapDocument = mapCreate.extend({
  layers: z.object({ ground: tileLayer, detail: tileLayer, upper: tileLayer, collision: z.array(z.boolean()).max(MAX_MAP_SIDE ** 2) }),
  zones: z.array(zone).max(128),
  spawns: z.array(cell).max(128),
  portals: z.array(portal).max(128),
  npcSpawns: z.array(npcSpawn).max(128).optional(),
  walls: z.array(wall).max(2 * MAX_MAP_SIDE * (MAX_MAP_SIDE + 1)).optional(),
}).superRefine((map, context) => {
  const inBounds = ({ x, y }: z.infer<typeof cell>) => x < map.width && y < map.height;
  for (const [key, values] of Object.entries(map.layers)) {
    if (values.length !== map.width * map.height) {
      context.addIssue({ code: 'custom', path: ['layers', key], message: 'La capa tiene dimensiones incorrectas.' });
    }
  }
  const edges = new Set<string>();
  for (const segment of map.walls ?? []) {
    const key = wallKey(segment);
    if (!wallWithin(segment, map.width, map.height) || edges.has(key)) {
      context.addIssue({ code: 'custom', path: ['walls'], message: `Tramo de muro repetido o fuera del mapa en (${segment.x}, ${segment.y}).` });
    }
    edges.add(key);
  }
  for (const point of map.spawns) {
    if (!inBounds(point) || map.layers.collision[point.y * map.width + point.x]) {
      context.addIssue({ code: 'custom', path: ['spawns'], message: `Punto de inicio bloqueado o fuera del mapa en (${point.x}, ${point.y}).` });
    }
  }
  for (const entry of map.portals) {
    if (!inBounds(entry)) context.addIssue({ code: 'custom', path: ['portals'], message: 'Un portal está fuera del mapa.' });
  }
  const zoneIds = new Set<string>();
  for (const area of map.zones) {
    if (area.x + area.width > map.width || area.y + area.height > map.height) {
      context.addIssue({ code: 'custom', path: ['zones'], message: 'Una zona está fuera del mapa.' });
    }
    if (area.id) {
      if (zoneIds.has(area.id)) context.addIssue({ code: 'custom', path: ['zones'], message: 'Hay identificadores de zona repetidos.' });
      zoneIds.add(area.id);
    }
  }
  const used = new Set<number>();
  for (const spawn of map.npcSpawns ?? []) {
    const index = spawn.y * map.width + spawn.x;
    if (!inBounds(spawn) || map.layers.collision[index] || used.has(index)) {
      context.addIssue({ code: 'custom', path: ['npcSpawns'], message: `Aparición de NPC bloqueada, repetida o fuera del mapa en (${spawn.x}, ${spawn.y}).` });
    }
    used.add(index);
    for (const { x, y } of spawn.patrol) {
      if (!inBounds({ x, y }) || map.layers.collision[y * map.width + x]) {
        context.addIssue({ code: 'custom', path: ['npcSpawns'], message: `Punto de patrulla bloqueado o fuera del mapa en (${x}, ${y}).` });
      }
    }
  }
});

export const mapChunkDocument = z.object({
  mapId: z.uuid(), revision: studioRevision,
  chunkX: z.int().min(0).max(MAX_MAP_CHUNKS_PER_AXIS - 1),
  chunkY: z.int().min(0).max(MAX_MAP_CHUNKS_PER_AXIS - 1),
  width: z.int().min(1).max(MAP_CHUNK_CELLS), height: z.int().min(1).max(MAP_CHUNK_CELLS),
  layers: z.object({ ground: chunkTileLayer, detail: chunkTileLayer, upper: chunkTileLayer, collision: z.array(z.boolean()).max(MAP_CHUNK_CELLS ** 2) }),
  walls: z.array(chunkWall).max(2 * MAP_CHUNK_CELLS * (MAP_CHUNK_CELLS + 1)),
  zones: z.array(chunkZone).max(128), spawns: z.array(chunkCell).max(128),
  portals: z.array(chunkPortal).max(128), npcSpawns: z.array(chunkNpcSpawn).max(128),
}).superRefine((chunk, context) => {
  const cells = chunk.width * chunk.height;
  for (const [layer, values] of Object.entries(chunk.layers)) {
    if (values.length !== cells) context.addIssue({ code: 'custom', path: ['layers', layer], message: 'La capa del chunk tiene dimensiones incorrectas.' });
  }
  const edges = new Set<string>();
  for (const wall of chunk.walls) {
    const key = `${wall.axis}:${wall.x}:${wall.y}`;
    const inBounds = wall.x + Number(wall.axis === 'x') <= chunk.width && wall.y + Number(wall.axis === 'y') <= chunk.height;
    if (!inBounds || edges.has(key)) context.addIssue({ code: 'custom', path: ['walls'], message: 'El chunk contiene un muro repetido o fuera de sus límites.' });
    edges.add(key);
  }
  for (const [field, entries] of Object.entries({ zones: chunk.zones, spawns: chunk.spawns, portals: chunk.portals, npcSpawns: chunk.npcSpawns })) {
    for (const entry of entries) {
      if (entry.x >= chunk.width || entry.y >= chunk.height) {
        context.addIssue({ code: 'custom', path: [field], message: 'Hay contenido fuera de los límites del chunk.' });
      }
      if ('width' in entry && entry.x + entry.width > chunk.width || 'height' in entry && entry.y + entry.height > chunk.height) {
        context.addIssue({ code: 'custom', path: [field], message: 'Una zona excede los límites del chunk.' });
      }
    }
  }
});

export const mapSave = z.object({ revision: studioRevision.max(2147483646), map: mapDocument });
export const mapListQuery = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });

export type MapDocument = z.infer<typeof mapDocument>;
export type MapChunkDocument = z.infer<typeof mapChunkDocument>;
export type Tile = z.infer<typeof tile>;
export type MapWall = z.infer<typeof wall>;
export type MapCell = z.infer<typeof cell>;
export type MapZone = z.infer<typeof zone>;
export type MapPortal = z.infer<typeof portal>;
export type MapNpcSpawn = z.infer<typeof npcSpawn>;
export type MapLayer = keyof MapDocument['layers'];
export interface StudioMap { id: string; revision: number; map: MapDocument }
export interface MapSummary { id: string; revision: number; name: string; width: number; height: number; tileSize: number }
export interface MapZoneSummary { id: string; name: string; zones: (MapZone & { id: string })[] }

export function emptyMap(setup: z.infer<typeof mapCreate>): MapDocument {
  const cells = setup.width * setup.height;
  return {
    ...setup,
    layers: { ground: Array(cells).fill(null), detail: Array(cells).fill(null), upper: Array(cells).fill(null), collision: Array(cells).fill(false) },
    zones: [], spawns: [], portals: [],
  };
}

export function extractMapChunk(mapId: string, revision: number, map: MapDocument, chunkX: number, chunkY: number): MapChunkDocument {
  const originX = chunkX * MAP_CHUNK_CELLS;
  const originY = chunkY * MAP_CHUNK_CELLS;
  const width = Math.min(MAP_CHUNK_CELLS, map.width - originX);
  const height = Math.min(MAP_CHUNK_CELLS, map.height - originY);
  if (width < 1 || height < 1) throw new RangeError('Las coordenadas quedan fuera del mapa.');
  const cells = <T>(source: readonly T[]) => {
    const result: T[] = [];
    for (let y = originY; y < originY + height; y += 1) {
      const start = y * map.width + originX;
      result.push(...source.slice(start, start + width));
    }
    return result;
  };
  const columns = Math.ceil(map.width / MAP_CHUNK_CELLS);
  const rows = Math.ceil(map.height / MAP_CHUNK_CELLS);
  const walls = (map.walls ?? []).filter((wall) =>
    Math.min(columns - 1, Math.floor(wall.x / MAP_CHUNK_CELLS)) === chunkX &&
    Math.min(rows - 1, Math.floor(wall.y / MAP_CHUNK_CELLS)) === chunkY,
  ).map((wall) => ({ ...wall, x: wall.x - originX, y: wall.y - originY }));
  const inChunk = ({ x, y }: { x: number; y: number }) => x >= originX && x < originX + width && y >= originY && y < originY + height;
  const local = <T extends { x: number; y: number }>(entry: T) => ({ ...entry, x: entry.x - originX, y: entry.y - originY });
  const zones = map.zones.flatMap((zone) => {
    const left = Math.max(zone.x, originX), top = Math.max(zone.y, originY);
    const right = Math.min(zone.x + zone.width, originX + width), bottom = Math.min(zone.y + zone.height, originY + height);
    return right > left && bottom > top ? [{ ...zone, x: left - originX, y: top - originY, width: right - left, height: bottom - top }] : [];
  });
  return mapChunkDocument.parse({
    mapId, revision, chunkX, chunkY, width, height,
    layers: {
      ground: cells(map.layers.ground), detail: cells(map.layers.detail), upper: cells(map.layers.upper), collision: cells(map.layers.collision),
    },
    walls, zones,
    spawns: map.spawns.filter(inChunk).map(local),
    portals: map.portals.filter(inChunk).map(local),
    npcSpawns: (map.npcSpawns ?? []).filter(inChunk).map(local),
  });
}

export const tileKey = ({ assetId, revision }: Pick<Tile, 'assetId' | 'revision'>) => `${assetId}:${revision}`;

export function wallKey({ x, y, axis }: Pick<MapWall, 'x' | 'y' | 'axis'>) {
  return `${axis}:${x}:${y}`;
}

export function wallWithin(wall: Pick<MapWall, 'x' | 'y' | 'axis'>, width: number, height: number) {
  return wall.x >= 0 && wall.y >= 0 && wall.x + Number(wall.axis === 'x') <= width &&
    wall.y + Number(wall.axis === 'y') <= height;
}

export function* mapTiles(map: MapDocument): Iterable<Tile> {
  for (const layer of TILE_LAYERS) for (const tile of map.layers[layer]) if (tile) yield tile;
  for (const wall of map.walls ?? []) if (wall.tile) yield wall.tile;
}
