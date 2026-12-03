import { z } from 'zod';
import { assetEdit, assetMetadata, MAX_PNG_EDGE } from './assets.js';
import { MAP_CHUNK_CELLS, MAX_WORLD_MAP_SIDE, mapChunkDocument, mapDocument } from './maps.js';
import { lootDocument, npcDocument } from './npcs.js';
import { itemDocument } from './items.js';
import { studioRevision } from './studio.js';

const worldTileset = z.object({
  assetId: z.uuid(), revision: studioRevision,
  name: assetEdit.shape.name,
  width: z.int().positive().max(MAX_PNG_EDGE), height: z.int().positive().max(MAX_PNG_EDGE),
  metadata: assetEdit.shape.metadata.pick({ grid: true }),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

const worldCharacterSprite = z.object({
  assetId: z.uuid(), revision: studioRevision, name: assetEdit.shape.name,
  width: z.int().positive().max(MAX_PNG_EDGE), height: z.int().positive().max(MAX_PNG_EDGE),
  metadata: assetMetadata.pick({ grid: true, anchor: true, animations: true }),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const worldMapManifest = z.object({
  map: mapDocument,
  tilesets: z.array(worldTileset),
  npcs: z.array(z.object({ id: z.uuid(), name: z.string(), title: z.string(), faction: npcDocument.shape.faction,
    greeting: z.string().max(1000).default('Saludos, viajero.'),
    level: z.int().min(1).max(100).default(1), health: z.int().min(1).max(1000000).default(30),
    attack: z.int().min(0).max(100000).default(0), armor: z.int().min(0).max(100000).default(0),
    attackRange: z.number().min(0.25).max(64).default(1), chaseSeconds: z.int().min(1).max(3600).default(15),
    returnSpeed: z.number().min(0.25).max(12).default(3),
    behavior: npcDocument.shape.behavior.default({ kind: 'stationary' }),
    loot: z.object({ id: z.uuid(), revision: studioRevision, table: lootDocument,
      items: z.array(z.object({ id: z.uuid(), revision: studioRevision, document: itemDocument })) }).nullable().default(null),
    sprite: worldCharacterSprite.nullable().default(null) })).default([]),
});
export const publishWorldMap = z.object({ revision: studioRevision });
export const worldMapChunk = z.object({
  document: mapChunkDocument,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const worldMapMetadata = z.object({
  mapId: z.uuid(), revision: studioRevision, name: z.string(),
  width: z.int().min(1).max(MAX_WORLD_MAP_SIDE), height: z.int().min(1).max(MAX_WORLD_MAP_SIDE),
  tileSize: z.union([z.literal(16), z.literal(32), z.literal(64)]),
  chunkSize: z.literal(MAP_CHUNK_CELLS), chunksAvailable: z.boolean(),
  tilesets: z.array(worldTileset),
  npcs: worldMapManifest.shape.npcs,
});
export type WorldMapManifest = z.infer<typeof worldMapManifest>;
export type WorldMapChunk = z.infer<typeof worldMapChunk>;
export type WorldMapMetadata = z.infer<typeof worldMapMetadata>;
export type WorldTileset = z.infer<typeof worldTileset>;
export type WorldCharacterSprite = z.infer<typeof worldCharacterSprite>;
export interface WorldMapRelease {
  id: string;
  mapId: string;
  revision: number;
  name: string;
  publishedAt: string;
}
