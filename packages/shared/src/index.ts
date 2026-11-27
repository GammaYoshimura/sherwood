import { z } from 'zod';

export * from './account.js';

export const SIMULATION_HZ = 20;
export const WORLD = { width: 960, height: 576, cell: 32, playerRadius: 12, speed: 150 };
export const TREELINE = [
  { x: 288, y: 128, width: 96, height: 96 },
  { x: 640, y: 96, width: 128, height: 96 },
  { x: 160, y: 384, width: 128, height: 96 },
  { x: 672, y: 352, width: 128, height: 128 },
] as const;

const direction = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
export const movement = z.object({ x: direction, y: direction });
export type Movement = z.infer<typeof movement>;

export interface Player {
  id: string;
  x: number;
  y: number;
  name: string;
  spriteId: string;
}

export interface Snapshot {
  tick: number;
  players: Player[];
}

export interface ClientEvents {
  move: (input: Movement) => void;
}

export interface ServerEvents {
  world: (snapshot: Snapshot) => void;
  worldClosed: (reason: 'session' | 'replaced' | 'deleted') => void;
}
