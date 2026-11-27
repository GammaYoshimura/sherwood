import { z } from 'zod';
import { characterInput } from './account.js';
import { studioRevision } from './studio.js';

export const ITEM_KINDS = { weapon: 'Arma', armor: 'Armadura', consumable: 'Consumible', material: 'Material', quest: 'Objeto de misión' } as const;
export const ITEM_RARITIES = { common: 'Común', rare: 'Raro', epic: 'Épico', legendary: 'Legendario' } as const;
export const ITEM_TRADE = { tradeable: 'Intercambiable', bound: 'Ligado', quest: 'Objeto de misión' } as const;
export const WEAPON_SLOTS = { mainHand: 'Mano principal', offHand: 'Mano secundaria', twoHand: 'Dos manos' } as const;
export const ARMOR_SLOTS = { head: 'Cabeza', shoulders: 'Hombros', chest: 'Pecho', hands: 'Manos', legs: 'Piernas', feet: 'Pies' } as const;
export const ITEM_STATS = {
  strength: { name: 'Fuerza', unit: 'puntos', limit: 10000 },
  intellect: { name: 'Intelecto', unit: 'puntos', limit: 10000 },
  stamina: { name: 'Aguante', unit: 'puntos', limit: 10000 },
  armor: { name: 'Armadura', unit: 'puntos', limit: 10000 },
  attackSpeed: { name: 'Velocidad de ataque', unit: '%', limit: 100 },
} as const;
export const MAX_ITEM_PRICE = 100_000_000;

const ref = z.object({ assetId: z.uuid(), revision: studioRevision });
const price = z.int().min(0).max(MAX_ITEM_PRICE).nullable();
const allowedTrade = z.enum(['tradeable', 'bound']);
const base = z.object({
  name: z.string().trim().min(1, 'Introduce el nombre del objeto.').max(100),
  description: z.string().trim().max(1200),
  rarity: z.enum(['common', 'rare', 'epic', 'legendary']),
  icon: ref.nullable(),
  maxStack: z.int().min(1, 'El apilamiento debe ser de al menos 1.').max(999),
  trade: allowedTrade,
  buyPrice: price,
  sellPrice: price,
});

const equipment = base.extend({
  bonuses: z.object({
    strength: z.int().min(-ITEM_STATS.strength.limit).max(ITEM_STATS.strength.limit),
    intellect: z.int().min(-ITEM_STATS.intellect.limit).max(ITEM_STATS.intellect.limit),
    stamina: z.int().min(-ITEM_STATS.stamina.limit).max(ITEM_STATS.stamina.limit),
    armor: z.int().min(-ITEM_STATS.armor.limit).max(ITEM_STATS.armor.limit),
    attackSpeed: z.int().min(-ITEM_STATS.attackSpeed.limit).max(ITEM_STATS.attackSpeed.limit),
  }),
  requirements: z.object({
    classId: characterInput.shape.classId.nullable(),
    minLevel: z.int().min(1).max(100),
  }),
  appearance: ref.extend({ offsetX: z.int().min(-48).max(48), offsetY: z.int().min(-48).max(48) }).nullable(),
});

export const itemDocument = z.discriminatedUnion('kind', [
  equipment.extend({ kind: z.literal('weapon'), slot: z.enum(['mainHand', 'offHand', 'twoHand'], 'Elige una ranura de arma.') }),
  equipment.extend({ kind: z.literal('armor'), slot: z.enum(['head', 'shoulders', 'chest', 'hands', 'legs', 'feet'], 'Elige una ranura de armadura.') }),
  base.extend({
    kind: z.literal('consumable'),
    effect: z.object({ kind: z.literal('heal'), amount: z.int().min(1).max(100_000), cooldownSeconds: z.int().min(0).max(3600) }),
  }),
  base.extend({ kind: z.literal('material') }),
  base.extend({ kind: z.literal('quest'), trade: z.literal('quest'), buyPrice: z.null(), sellPrice: z.null() }),
]);

export const itemRevision = z.object({ revision: studioRevision.max(2147483646) });
export const itemSave = itemRevision.extend({ item: itemDocument });
export const itemList = z.object({
  q: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export type ItemDocument = z.infer<typeof itemDocument>;
export type ItemKind = ItemDocument['kind'];
export type ItemAsset = z.infer<typeof ref>;
export type Equipment = Extract<ItemDocument, { kind: 'armor' | 'weapon' }>;
export interface StudioItem { id: string; revision: number; item: ItemDocument }
export interface ItemSummary { id: string; revision: number; name: string; kind: ItemKind; rarity: ItemDocument['rarity'] }
export interface ItemPage { items: ItemSummary[]; hasMore: boolean }

export function formatCopper(copper: number) {
  const gold = Math.floor(copper / 10000), silver = Math.floor(copper / 100) % 100;
  return [gold ? `${gold} o` : '', silver ? `${silver} p` : '', `${copper % 100} c`].filter(Boolean).join(' ');
}
