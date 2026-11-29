import { z } from 'zod';
import { studioRevision } from './studio.js';

export const skillDocument = z.object({
  name: z.string().trim().min(1, 'Introduce el nombre de la habilidad.').max(100),
  target: z.enum(['enemy', 'ally', 'self']),
  range: z.number().min(0).max(100),
  cost: z.int().min(0).max(100000),
  castMs: z.int().min(0).max(600000),
  cooldownMs: z.int().min(0).max(3600000),
  gcdMs: z.int().min(0).max(600000),
  effect: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('physical'), amount: z.int().min(1).max(1000000) }),
    z.object({ kind: z.literal('magic'), amount: z.int().min(1).max(1000000) }),
    z.object({ kind: z.literal('heal'), amount: z.int().min(1).max(1000000) }),
    z.object({ kind: z.literal('status'), durationMs: z.int().min(1).max(3600000),
      stacks: z.int().min(1).max(100), renewal: z.enum(['refresh', 'extend', 'keep']) }),
  ]),
});
export const skillSave = z.object({ revision: studioRevision.max(2147483646), document: skillDocument });
export type SkillDocument = z.infer<typeof skillDocument>;
