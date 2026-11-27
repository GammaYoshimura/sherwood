import type { MapCell, MapDocument, MapLayer, MapZone, Tile } from '@sherwood/shared';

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
