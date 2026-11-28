import type { DestinationIntent, KeyboardIntent, Point } from './movement.js';

export * from './account.js';
export * from './movement.js';
export * from './studio.js';
export * from './assets.js';
export * from './maps.js';
export * from './items.js';
export * from './npcs.js';
export * from './quests.js';
export * from './world-maps.js';

export interface Player extends Point {
  id: string;
  name: string;
  spriteId: string;
}

export interface Snapshot {
  tick: number;
  players: Player[];
}

export interface ClientEvents {
  move: (input: KeyboardIntent) => void;
  moveTo: (input: DestinationIntent) => void;
}

export interface MovementState extends Point {
  acknowledged: number;
  destination: Point | null;
  rejected: number | null;
}

export interface ServerEvents {
  worldMap: (releaseId: string | null) => void;
  world: (snapshot: Snapshot) => void;
  movementState: (state: MovementState) => void;
  worldClosed: (reason: 'session' | 'replaced' | 'deleted') => void;
}
