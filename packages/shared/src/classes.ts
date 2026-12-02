import { z } from 'zod';
import { studioRevision } from './studio.js';

const attributes = z.object({
  health: z.int().min(1).max(100000),
  power: z.int().min(0).max(100000),
  strength: z.int().min(0).max(100000),
  agility: z.int().min(0).max(100000),
  intellect: z.int().min(0).max(100000),
  stamina: z.int().min(0).max(100000).default(0),
});
const growth = attributes.extend({ health: z.int().min(0).max(100000) });
export const classDocument = z.object({
  name: z.string().trim().min(1, 'Introduce el nombre de la clase.').max(100),
  icon: z.object({ assetId: z.uuid(), revision: studioRevision }).nullable(),
  resource: z.enum(['mana', 'energy', 'rage']),
  initial: attributes,
  growth,
  experience: z.array(z.int().min(0).max(100000000)).length(10),
}).superRefine((value, context) => {
  if (value.experience[0] !== 0 || value.experience.some((xp, i) => i > 0 && xp <= value.experience[i - 1]!)) {
    context.addIssue({ code: 'custom', path: ['experience'], message: 'La experiencia acumulada debe empezar en 0 y crecer en cada nivel.' });
  }
});
export const classSave = z.object({ revision: studioRevision.max(2147483646), document: classDocument });
export type ClassDocument = z.infer<typeof classDocument>;
