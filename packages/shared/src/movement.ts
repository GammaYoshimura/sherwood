import { z } from 'zod';
import { wallKey } from './maps.js';
import type { MapDocument, MapPortal } from './maps.js';

export const SIMULATION_HZ = 20;
export const STEP_MS = 1000 / SIMULATION_HZ;
export const WORLD = { width: 960, height: 576, cell: 32, playerRadius: 12, speed: 150 };
export const CHUNK_CELLS = 8;
export const TREELINE = [
  { x: 288, y: 128, width: 96, height: 96 },
  { x: 640, y: 96, width: 128, height: 96 },
  { x: 160, y: 384, width: 128, height: 96 },
  { x: 672, y: 352, width: 128, height: 128 },
] as const;

const direction = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
const sequence = z.int().positive();
export const movement = z.object({ x: direction, y: direction });
export const keyboardIntent = movement.extend({ sequence });
export const destinationIntent = z.object({ x: z.number(), y: z.number(), sequence });

export type Movement = z.infer<typeof movement>;
export type KeyboardIntent = z.infer<typeof keyboardIntent>;
export type DestinationIntent = z.infer<typeof destinationIntent>;

export interface Point {
  x: number;
  y: number;
}

export const SPAWN = { x: WORLD.width / 2, y: WORLD.height / 2 } as const;
export const STEP_DISTANCE = WORLD.speed / SIMULATION_HZ;

export function portalAt(portals: readonly MapPortal[], position: Point) {
  const x = Math.floor(position.x / WORLD.cell), y = Math.floor(position.y / WORLD.cell);
  return portals.find((portal) => portal.x === x && portal.y === y);
}

interface Obstacle extends Point { width: number; height: number }
export interface WorldGeometry {
  width: number;
  height: number;
  spawn: Point;
  obstacles: (from: Point, to: Point) => Iterable<Obstacle>;
}

export const forestGeometry: WorldGeometry = { ...WORLD, spawn: SPAWN, obstacles: () => TREELINE };

export function mapGeometry(map: MapDocument): WorldGeometry {
  const { width, height, layers, spawns } = map;
  const { cell, playerRadius } = WORLD;
  const walls = new Set(map.walls?.map(wallKey));
  const wallThickness = 4;
  const first = layers.collision.indexOf(false);
  const start = spawns[0] ?? { x: first % width, y: Math.floor(first / width) };
  return {
    width: width * cell, height: height * cell,
    spawn: { x: (start.x + 0.5) * cell, y: (start.y + 0.5) * cell },
    *obstacles(from, to) {
      const margin = playerRadius + (walls.size ? wallThickness / 2 : 0);
      const left = Math.max(0, Math.floor((Math.min(from.x, to.x) - margin) / cell));
      const top = Math.max(0, Math.floor((Math.min(from.y, to.y) - margin) / cell));
      const right = Math.min(width - 1, Math.floor((Math.max(from.x, to.x) + margin) / cell));
      const bottom = Math.min(height - 1, Math.floor((Math.max(from.y, to.y) + margin) / cell));
      for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x <= right; x += 1) {
          if (layers.collision[y * width + x]) yield { x: x * cell, y: y * cell, width: cell, height: cell };
        }
      }
      if (!walls.size) return;
      for (let y = top; y <= bottom + 1; y += 1) {
        for (let x = left; x <= right + 1; x += 1) {
          if (walls.has(wallKey({ x, y, axis: 'x' }))) {
            yield { x: x * cell, y: y * cell - wallThickness / 2, width: cell, height: wallThickness };
          }
          if (walls.has(wallKey({ x, y, axis: 'y' }))) {
            yield { x: x * cell - wallThickness / 2, y: y * cell, width: wallThickness, height: cell };
          }
        }
      }
    },
  };
}

export function isWalkable(point: Point, geometry = forestGeometry): boolean {
  const { x, y } = point;
  const radius = WORLD.playerRadius;
  if (!(x >= radius && x <= geometry.width - radius && y >= radius && y <= geometry.height - radius)) return false;
  for (const obstacle of geometry.obstacles(point, point)) {
    if (x + radius > obstacle.x && x - radius < obstacle.x + obstacle.width &&
        y + radius > obstacle.y && y - radius < obstacle.y + obstacle.height) return false;
  }
  return true;
}

export function stepPlayer(player: Point, input: Movement, geometry = forestGeometry): void {
  const magnitude = Math.hypot(input.x, input.y);
  if (magnitude === 0) return;

  const stride = STEP_DISTANCE / magnitude;
  const nextX = player.x + input.x * stride;
  const nextY = player.y + input.y * stride;
  if (isWalkable({ x: nextX, y: player.y }, geometry)) player.x = nextX;
  if (isWalkable({ x: player.x, y: nextY }, geometry)) player.y = nextY;
}

export function interpolatePosition(from: Point, to: Point, fraction: number): Point {
  const weight = Math.max(0, Math.min(1, fraction));
  return { x: from.x + (to.x - from.x) * weight, y: from.y + (to.y - from.y) * weight };
}
