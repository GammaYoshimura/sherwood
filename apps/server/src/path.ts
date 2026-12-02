import { forestGeometry, isWalkable, STEP_DISTANCE, WORLD } from '@sherwood/shared';
import type { Point, WorldGeometry } from '@sherwood/shared';

const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const RADIUS = WORLD.playerRadius;

function interval(start: number, end: number, low: number, high: number): [number, number] {
  if (start === end) return start > low && start < high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (low - start) / (end - start);
  const b = (high - start) / (end - start);
  return [Math.min(a, b), Math.max(a, b)];
}

function clearPath(from: Point, to: Point, geometry: WorldGeometry): boolean {
  if (!isWalkable(to, geometry)) return false;
  for (const obstacle of geometry.obstacles(from, to)) {
    const [enterX, leaveX] = interval(from.x, to.x, obstacle.x - RADIUS, obstacle.x + obstacle.width + RADIUS);
    const [enterY, leaveY] = interval(from.y, to.y, obstacle.y - RADIUS, obstacle.y + obstacle.height + RADIUS);
    if (Math.max(enterX, enterY, 0) < Math.min(leaveX, leaveY, 1)) return false;
  }
  return true;
}

export function findPath(start: Point, target: Point, geometry = forestGeometry, maxVisited = Infinity): Point[] | null {
  if (!isWalkable(start, geometry) || !isWalkable(target, geometry)) return null;
  const clear = (from: Point, to: Point) => clearPath(from, to, geometry);
  if (clear(start, target)) return [target];

  const columns = geometry.width / WORLD.cell;
  const rows = geometry.height / WORLD.cell;
  const cellIndex = ({ x, y }: Point) => Math.floor(y / WORLD.cell) * columns + Math.floor(x / WORLD.cell);
  const cellCenter = (index: number) => ({
    x: (index % columns + 0.5) * WORLD.cell, y: (Math.floor(index / columns) + 0.5) * WORLD.cell,
  });
  const origin = cellIndex(start), end = cellIndex(target);
  if (!clear(start, cellCenter(origin)) || !clear(cellCenter(end), target)) return null;
  const previous = new Map([[origin, origin]]);
  const queue = [origin];

  for (let i = 0; i < queue.length && !previous.has(end); i += 1) {
    if (i >= maxVisited) return null;
    const index = queue[i]!;
    const col = index % columns;
    const row = Math.floor(index / columns);
    const center = cellCenter(index);
    for (const [dx, dy] of NEIGHBORS) {
      const x = col + dx;
      const y = row + dy;
      if (x < 0 || x >= columns || y < 0 || y >= rows) continue;
      const next = y * columns + x;
      if (previous.has(next) || !clear(center, cellCenter(next))) continue;
      previous.set(next, index);
      queue.push(next);
    }
  }
  if (!previous.has(end)) return null;

  const cells = [target];
  for (let index = end; index !== origin; index = previous.get(index)!) cells.push(cellCenter(index));
  cells.push(cellCenter(origin));
  cells.reverse();

  // Skip grid centers whenever the whole segment has room for the character.
  const route: Point[] = [];
  let position = start;
  for (let index = 0; index < cells.length;) {
    let next = Math.min(cells.length - 1, index + 31);
    while (next > index && !clear(position, cells[next]!)) next -= 1;
    position = cells[next]!;
    route.push(position);
    index = next + 1;
  }
  return route;
}

export function followPath(position: Point, route: Point[]) {
  let remaining = STEP_DISTANCE;
  while (remaining > 0 && route.length) {
    const next = route[0]!;
    const x = next.x - position.x;
    const y = next.y - position.y;
    const distance = Math.hypot(x, y);
    if (distance > remaining) {
      position.x += x * remaining / distance;
      position.y += y * remaining / distance;
      return;
    }
    position.x = next.x;
    position.y = next.y;
    remaining -= distance;
    route.shift();
  }
}
