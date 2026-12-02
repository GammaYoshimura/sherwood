import { z } from 'zod';
import { studioRevision } from './studio.js';

export const NPC_FACTIONS = { friendly: 'Amistoso', neutral: 'Neutral', hostile: 'Hostil' } as const;
export const NPC_BEHAVIORS = { stationary: 'Estático', patrol: 'Patrulla', aggressive: 'Agresivo' } as const;

const name = z.string().trim().min(1, 'Introduce un nombre.').max(100);
const speed = z.number().min(0.25).max(12);
const radius = z.number().min(0.25).max(64);
const behavior = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stationary') }),
  z.object({ kind: z.literal('patrol'), speed, waitSeconds: z.int().min(0).max(3600) }),
  z.object({ kind: z.literal('aggressive'), speed, perception: radius, leash: radius }),
]).refine((rule) => rule.kind !== 'aggressive' || rule.leash >= rule.perception, {
  message: 'El radio de retorno debe cubrir al menos el radio de percepción.',
});

export const npcDocument = z.object({
  name, title: z.string().trim().max(100),
  greeting: z.string().trim().max(1000).default('Saludos, viajero.'),
  sprite: z.object({ assetId: z.uuid(), revision: studioRevision }).nullable(),
  faction: z.enum(['friendly', 'neutral', 'hostile']),
  level: z.int().min(1).max(100),
  health: z.int().min(1, 'La salud debe ser de al menos 1.').max(1_000_000),
  mana: z.int().min(0).max(1_000_000),
  attack: z.int().min(0).max(100_000),
  armor: z.int().min(0).max(100_000),
  attackRange: radius.default(1),
  chaseSeconds: z.int().min(1).max(3600).default(15),
  returnSpeed: speed.default(3),
  behavior,
  lootId: z.uuid().nullable(),
  retired: z.boolean(),
});

const lootEntry = z.object({
  itemId: z.uuid(), chance: z.int().min(1).max(10000), min: z.int().min(1).max(999), max: z.int().min(1).max(999),
  group: z.string().trim().min(1).max(40).nullable(),
}).refine((row) => row.min <= row.max, { message: 'La cantidad mínima debe ser menor o igual a la máxima.' });

export const lootDocument = z.object({ name, entries: z.array(lootEntry).min(1, 'Añade al menos un objeto.').max(128) })
  .superRefine(({ entries }, context) => {
    const totals = new Map<string, number>();
    for (const row of entries) if (row.group) totals.set(row.group, (totals.get(row.group) ?? 0) + row.chance);
    for (const [group, total] of totals) {
      if (total > 10000) context.addIssue({ code: 'custom', message: `Las probabilidades del grupo «${group}» superan el 100 %.` });
    }
  });

export const npcSave = z.object({ revision: studioRevision.max(2147483646), document: npcDocument });
export const lootSave = npcSave.extend({ document: lootDocument });
export type NpcDocument = z.infer<typeof npcDocument>;
export type LootDocument = z.infer<typeof lootDocument>;
export type LootEntry = z.infer<typeof lootEntry>;
export interface EncounterDraft<T> { id: string; revision: number; document: T }
export interface EncounterPage<T> { entries: EncounterDraft<T>[]; hasMore: boolean }

export function simulateLoot(table: LootDocument, random: () => number = Math.random) {
  const results: { itemId: string; quantity: number }[] = [];
  const groups = new Map<string, { roll: number; total: number }>();
  const award = (row: LootEntry) => results.push({ itemId: row.itemId, quantity: row.min + Math.floor(random() * (row.max - row.min + 1)) });
  for (const row of table.entries) {
    if (!row.group) {
      if (random() * 10000 < row.chance) award(row);
      continue;
    }
    const group = groups.get(row.group) ?? { roll: random() * 10000, total: 0 };
    if (group.roll >= group.total && group.roll < group.total + row.chance) award(row);
    group.total += row.chance;
    groups.set(row.group, group);
  }
  return results;
}
