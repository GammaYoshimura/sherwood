import { z } from 'zod';
import { assetEdit, assetMetadata, MAX_PNG_EDGE } from './assets.js';
import { mapChunkDocument, mapDocument } from './maps.js';
import { npcDocument } from './npcs.js';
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
    sprite: worldCharacterSprite.nullable().default(null) })).default([]),
});
export const publishWorldMap = z.object({ revision: studioRevision });
export const worldMapChunk = z.object({
  document: mapChunkDocument,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type WorldMapManifest = z.infer<typeof worldMapManifest>;
export type WorldMapChunk = z.infer<typeof worldMapChunk>;
export type WorldTileset = z.infer<typeof worldTileset>;
export type WorldCharacterSprite = z.infer<typeof worldCharacterSprite>;
export interface WorldMapRelease {
  id: string;
  mapId: string;
  revision: number;
  name: string;
  publishedAt: string;
}
