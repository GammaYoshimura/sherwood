import { z } from 'zod';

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

export function isWalkable({ x, y }: Point): boolean {
  const radius = WORLD.playerRadius;
  return x >= radius && x <= WORLD.width - radius && y >= radius && y <= WORLD.height - radius &&
    !TREELINE.some((tree) => x + radius > tree.x && x - radius < tree.x + tree.width &&
      y + radius > tree.y && y - radius < tree.y + tree.height);
}

export function stepPlayer(player: Point, input: Movement): void {
  const magnitude = Math.hypot(input.x, input.y);
  if (magnitude === 0) return;

  const stride = STEP_DISTANCE / magnitude;
  const nextX = player.x + input.x * stride;
  const nextY = player.y + input.y * stride;
  if (isWalkable({ x: nextX, y: player.y })) player.x = nextX;
  if (isWalkable({ x: player.x, y: nextY })) player.y = nextY;
}

export function interpolatePosition(from: Point, to: Point, fraction: number): Point {
  const weight = Math.max(0, Math.min(1, fraction));
  return { x: from.x + (to.x - from.x) * weight, y: from.y + (to.y - from.y) * weight };
}
