import type { DestinationIntent, KeyboardIntent, Point } from './movement.js';

export * from './account.js';
export * from './movement.js';
export * from './studio.js';
export * from './assets.js';
export * from './maps.js';
export * from './items.js';
export * from './npcs.js';
export * from './quests.js';
export * from './classes.js';
export * from './skills.js';
export * from './peoples.js';
export * from './world-maps.js';

export const JUMP_TICKS = 12;
export interface Jump {
  kind: 'hop' | 'flip';
  tick: number;
}

export interface Player extends Point {
  id: string;
  name: string;
  spriteId: string;
  jump?: Jump;
}

export interface Snapshot {
  tick: number;
  players: Player[];
  npcs?: NpcPresence[];
}

export interface NpcPresence extends Point {
  spawnX: number; spawnY: number; npcId: string; health: number; maxHealth: number; alive: boolean;
}

export interface ClientEvents {
  move: (input: KeyboardIntent) => void;
  moveTo: (input: DestinationIntent) => void;
  jump: () => void;
  usePortal: () => void;
  chatSay: (message: string) => void;
  chatMap: (message: string) => void;
  interactNpc: (target: { x: number; y: number }) => void;
  useRecovery: () => void;
  attackNpc: (target: { x: number; y: number }) => void;
  inventoryOpen: () => void;
  inventoryMove: (request: { from: number; to: number; split: boolean }) => void;
  lootOpen: () => void;
  lootTake: (request: { lootId: string; entryId: string }) => void;
}

export interface ChatMessage { name: string; text: string }
export interface CharacterAttributes { stamina: number; strength: number; agility: number; intellect: number }
export interface InventoryEntry { slot: number; name: string; quantity: number; rarity: string }
export interface LootView { id: string; name: string; entries: { id: string; name: string; quantity: number; rarity: string }[] }

export interface MovementState extends Point {
  acknowledged: number;
  destination: Point | null;
  rejected: number | null;
  health: number;
  maxHealth: number;
  resource: number;
  maxResource: number;
  resourceName: 'Maná' | 'Energía' | 'Ira';
}

export interface ServerEvents {
  worldMap: (releaseId: string | null, revision?: number, destinations?: Record<string, string>) => void;
  portalDenied: (reason: 'outside' | 'destination') => void;
  world: (snapshot: Snapshot) => void;
  movementState: (state: MovementState) => void;
  worldClosed: (reason: 'session' | 'replaced' | 'deleted') => void;
  chatSay: (message: ChatMessage) => void;
  chatMap: (message: ChatMessage) => void;
  npcDialogue: (message: { name: string; title: string; text: string } | null) => void;
  recoveryResult: (result: { ok: boolean; message: string }) => void;
  characterAttributes: (attributes: CharacterAttributes | null) => void;
  attackResult: (message: string) => void;
  inventoryUpdate: (entries: InventoryEntry[]) => void;
  lootUpdate: (loot: LootView | null, message?: string) => void;
}
