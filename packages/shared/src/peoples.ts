import { z } from 'zod';
import { studioRevision } from './studio.js';

const name = z.string().trim().min(1, 'Introduce un nombre.').max(100);
const identity = {
  name, description: z.string().trim().max(4000), available: z.boolean(),
  icon: z.object({ assetId: z.uuid(), revision: studioRevision }).nullable(),
};
export const factionDocument = z.object({ ...identity });
export const raceDocument = z.object({ ...identity, factionId: z.uuid().nullable(),
  classIds: z.array(z.uuid()).max(100).refine((ids) => new Set(ids).size === ids.length, 'Hay clases repetidas.'),
});
export const factionSave = z.object({ revision: studioRevision.max(2147483646), document: factionDocument });
export const raceSave = z.object({ revision: studioRevision.max(2147483646), document: raceDocument });
export type FactionDocument = z.infer<typeof factionDocument>;
export type RaceDocument = z.infer<typeof raceDocument>;
