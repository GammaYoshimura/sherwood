import { MAX_MAP_SIDE, wallKey, wallWithin } from '@sherwood/shared';
import type { MapCell, MapDocument, MapLayer, MapPortal, MapWall, MapZone, Tile } from '@sherwood/shared';

type Value = Tile | boolean | null;
type Rectangle = Pick<MapZone, 'x' | 'y' | 'width' | 'height'>;
export interface MapClipboard {
  layer: MapLayer;
  width: number;
  height: number;
  values: Value[];
}

export const indexOf = (map: MapDocument, cell: MapCell) => cell.y * map.width + cell.x;
export const sameCell = (a: MapCell, b: MapCell) => a.x === b.x && a.y === b.y;

export function resizeMap(map: MapDocument, mapId: string, width: number, height: number) {
  if (![width, height].every((side) => Number.isInteger(side) && side >= 1 && side <= MAX_MAP_SIDE)) {
    return { message: `El ancho y el alto deben estar entre 1 y ${MAX_MAP_SIDE} celdas.` };
  }
  if (width === map.width && height === map.height) return { map };
  const contains = (x: number, y: number) => x < width && y < height;
  if (width < map.width || height < map.height) {
    if (map.walls?.some((wall) => !wallWithin(wall, width, height))) {
      return { message: 'El borde que quieres recortar contiene un tramo de muro.' };
    }
    if (map.spawns.some(({ x, y }) => !contains(x, y))) {
      return { message: 'El borde que quieres recortar contiene un punto de inicio.' };
    }
    if (map.npcSpawns?.some(({ x, y, patrol }) => !contains(x, y) || patrol.some((point) => !contains(point.x, point.y)))) {
      return { message: 'El borde que quieres recortar contiene una aparición o una ruta de NPC.' };
    }
    if (map.zones.some((zone) => !contains(zone.x + zone.width - 1, zone.y + zone.height - 1))) {
      return { message: 'El borde que quieres recortar contiene parte de una zona.' };
    }
    if (map.portals.some(({ x, y, targetMapId, targetX, targetY }) =>
      !contains(x, y) || (targetMapId === mapId && !contains(targetX, targetY)))) {
      return { message: 'El borde que quieres recortar contiene un portal o su destino.' };
    }
    if (Object.values(map.layers).some((layer) =>
      layer.some((value, index) => value && !contains(index % map.width, Math.floor(index / map.width))))) {
      return { message: 'El borde que quieres recortar contiene teselas o colisiones.' };
    }
  }

  const resizeLayer = <T>(cells: T[], empty: T) => Array.from({ length: width * height }, (_, index) => {
    const x = index % width;
    const y = Math.floor(index / width);
    return x < map.width && y < map.height ? cells[y * map.width + x] ?? empty : empty;
  });
  const { ground, detail, upper, collision } = map.layers;
  return { map: {
    ...map, width, height,
    layers: {
      ground: resizeLayer(ground, null), detail: resizeLayer(detail, null),
      upper: resizeLayer(upper, null), collision: resizeLayer(collision, false),
    },
  } };
}

export function rectangle(a: MapCell, b: MapCell): Rectangle {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 };
}

export function line(start: MapCell, end: MapCell) {
  const points: MapCell[] = [];
  let { x, y } = start;
  const dx = Math.abs(end.x - x), dy = -Math.abs(end.y - y);
  const stepX = Math.sign(end.x - x), stepY = Math.sign(end.y - y);
  let error = dx + dy;
  for (;;) {
    points.push({ x, y });
    if (x === end.x && y === end.y) return points;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += stepX; }
    if (twice <= dx) { error += dx; y += stepY; }
  }
}

export function wallLine(start: MapCell, end: MapCell, side: MapPortal['facing']) {
  const alongX = side === 'north' || side === 'south';
  const first = Math.min(alongX ? start.x : start.y, alongX ? end.x : end.y);
  const last = Math.max(alongX ? start.x : start.y, alongX ? end.x : end.y);
  const axis = alongX ? 'x' as const : 'y' as const;
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    axis, x: alongX ? first + i : start.x + Number(side === 'east'),
    y: alongX ? start.y + Number(side === 'south') : first + i,
  }));
}

export function paintWalls(map: MapDocument, edges: ReturnType<typeof wallLine>, style?: Pick<MapWall, 'height' | 'tile'>) {
  const walls = new Map(map.walls?.map((wall) => [wallKey(wall), wall]));
  let changed = false;
  for (const edge of edges) {
    const key = wallKey(edge);
    if (!style) {
      if (walls.delete(key)) changed = true;
    } else {
      const current = walls.get(key);
      if (current?.height === style.height && equal(current.tile, style.tile)) continue;
      walls.set(key, { ...edge, ...style });
      changed = true;
    }
  }
  return changed ? { ...map, walls: [...walls.values()] } : map;
}

function equal(a: Value | undefined, b: Value | undefined) {
  if (a === b) return true;
  return !!a && !!b && typeof a === 'object' && typeof b === 'object' &&
    a.assetId === b.assetId && a.revision === b.revision && a.frame === b.frame;
}

function replaceLayer(map: MapDocument, layer: MapLayer, values: Value[]): MapDocument {
  return { ...map, layers: { ...map.layers, [layer]: values } };
}

export function paint(map: MapDocument, layer: MapLayer, cells: Iterable<MapCell>, value: Value) {
  const values = [...map.layers[layer]];
  let changed = false;
  for (const cell of cells) {
    const index = indexOf(map, cell);
    if (!equal(values[index], value)) { values[index] = value; changed = true; }
  }
  return changed ? replaceLayer(map, layer, values) : map;
}

export function fill(map: MapDocument, layer: MapLayer, cell: MapCell, value: Value) {
  const values = [...map.layers[layer]];
  const start = indexOf(map, cell);
  const original = values[start];
  if (equal(original, value)) return map;
  const queue = [start];
  values[start] = value;
  for (const index of queue) {
    const x = index % map.width;
    const neighbors = [];
    if (x > 0) neighbors.push(index - 1);
    if (x < map.width - 1) neighbors.push(index + 1);
    if (index >= map.width) neighbors.push(index - map.width);
    if (index + map.width < values.length) neighbors.push(index + map.width);
    for (const next of neighbors) {
      if (equal(values[next], original)) { values[next] = value; queue.push(next); }
    }
  }
  return replaceLayer(map, layer, values);
}

export function copyArea(map: MapDocument, layer: MapLayer, area: Rectangle): MapClipboard {
  const values = [];
  for (let y = area.y; y < area.y + area.height; y += 1) {
    const start = y * map.width + area.x;
    values.push(...map.layers[layer].slice(start, start + area.width));
  }
  return { layer, width: area.width, height: area.height, values };
}

export function pasteArea(map: MapDocument, cell: MapCell, clipboard: MapClipboard) {
  const { layer, values, width, height } = clipboard;
  const copy = [...map.layers[layer]];
  let changed = false;
  for (let y = 0; y < height && cell.y + y < map.height; y += 1) {
    for (let x = 0; x < width && cell.x + x < map.width; x += 1) {
      const destination = indexOf(map, { x: cell.x + x, y: cell.y + y });
      const value = values[y * width + x];
      if (value !== undefined && !equal(copy[destination], value)) { copy[destination] = value; changed = true; }
    }
  }
  return changed ? replaceLayer(map, layer, copy) : map;
}

export function winningZone(zones: MapZone[], cell: MapCell) {
  let winner: MapZone | undefined;
  for (const zone of zones) {
    if (zone.priority >= (winner?.priority ?? -1) && cell.x >= zone.x && cell.y >= zone.y &&
      cell.x < zone.x + zone.width && cell.y < zone.y + zone.height) winner = zone;
  }
  return winner;
}
