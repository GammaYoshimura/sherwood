import { z } from 'zod';
import { studioRevision } from './studio.js';
import { MAX_MAP_SIDE } from './maps.js';

const name = z.string().trim().min(1, 'Introduce un nombre.').max(100);
const identity = {
  name, description: z.string().trim().max(4000), available: z.boolean(),
  icon: z.object({ assetId: z.uuid(), revision: studioRevision }).nullable(),
};
export const factionDocument = z.object({ ...identity,
  relations: z.array(z.object({ factionId: z.uuid(), attitude: z.enum(['friendly', 'neutral', 'hostile']) })).max(100)
    .refine((rows) => new Set(rows.map((row) => row.factionId)).size === rows.length, 'Hay relaciones repetidas.').optional(),
});
export const raceDocument = z.object({ ...identity, factionId: z.uuid().nullable(),
  classIds: z.array(z.uuid()).max(100).refine((ids) => new Set(ids).size === ids.length, 'Hay clases repetidas.'),
  start: z.object({ mapId: z.uuid(), x: z.int().min(0).max(MAX_MAP_SIDE - 1), y: z.int().min(0).max(MAX_MAP_SIDE - 1) }).nullable().optional(),
});
export const factionSave = z.object({ revision: studioRevision.max(2147483646), document: factionDocument });
export const raceSave = z.object({ revision: studioRevision.max(2147483646), document: raceDocument });
export type FactionDocument = z.infer<typeof factionDocument>;
export type RaceDocument = z.infer<typeof raceDocument>;
export const originCatalog = z.array(z.object({
  id: z.uuid(), name, description: z.string(), races: z.array(z.object({
    id: z.uuid(), name, description: z.string(),
    start: z.object({ mapId: z.uuid(), x: z.int(), y: z.int() }),
    classes: z.array(z.object({ id: z.uuid(), name, resource: z.enum(['mana', 'energy', 'rage']).optional(),
      health: z.int().min(1).max(1100000).optional(), power: z.int().min(0).max(100000).optional(),
      attributes: z.object({ stamina: z.int().min(0), strength: z.int().min(0), agility: z.int().min(0), intellect: z.int().min(0) }).optional() })),
  })),
}));
export type OriginCatalog = z.infer<typeof originCatalog>;
