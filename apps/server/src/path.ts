import { isWalkable, STEP_DISTANCE, TREELINE, WORLD } from '@sherwood/shared';
import type { Point } from '@sherwood/shared';

const COLS = WORLD.width / WORLD.cell;
const ROWS = WORLD.height / WORLD.cell;
const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const RADIUS = WORLD.playerRadius;

function interval(start: number, end: number, low: number, high: number): [number, number] {
  if (start === end) return start > low && start < high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (low - start) / (end - start);
  const b = (high - start) / (end - start);
  return [Math.min(a, b), Math.max(a, b)];
}

function clearPath(from: Point, to: Point): boolean {
  if (!isWalkable(to)) return false;
  return !TREELINE.some((tree) => {
    const [enterX, leaveX] = interval(from.x, to.x, tree.x - RADIUS, tree.x + tree.width + RADIUS);
    const [enterY, leaveY] = interval(from.y, to.y, tree.y - RADIUS, tree.y + tree.height + RADIUS);
    return Math.max(enterX, enterY, 0) < Math.min(leaveX, leaveY, 1);
  });
}

function cellIndex(point: Point) {
  return Math.floor(point.y / WORLD.cell) * COLS + Math.floor(point.x / WORLD.cell);
}

function cellCenter(index: number): Point {
  return {
    x: (index % COLS + 0.5) * WORLD.cell,
    y: (Math.floor(index / COLS) + 0.5) * WORLD.cell,
  };
}

export function findPath(start: Point, target: Point): Point[] | null {
  if (!isWalkable(start) || !isWalkable(target)) return null;
  if (clearPath(start, target)) return [target];

  const origin = cellIndex(start);
  const end = cellIndex(target);
  if (!clearPath(start, cellCenter(origin)) || !clearPath(cellCenter(end), target)) return null;
  const previous = new Map([[origin, origin]]);
  const queue = [origin];

  for (let i = 0; i < queue.length && !previous.has(end); i += 1) {
    const index = queue[i]!;
    const col = index % COLS;
    const row = Math.floor(index / COLS);
    const center = cellCenter(index);
    for (const [dx, dy] of NEIGHBORS) {
      const x = col + dx;
      const y = row + dy;
      if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
      const next = y * COLS + x;
      if (previous.has(next) || !clearPath(center, cellCenter(next))) continue;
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
    let next = cells.length - 1;
    while (next > index && !clearPath(position, cells[next]!)) next -= 1;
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
