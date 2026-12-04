import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { itemDocument, simulateLoot } from '@sherwood/shared';
import type { InventoryEntry, LootView, WorldMapManifest } from '@sherwood/shared';
import { z } from 'zod';

const entriesSchema = z.array(z.object({ id: z.uuid(), itemId: z.uuid(), revision: z.int().positive(), quantity: z.int().positive(), document: itemDocument }));
type Entry = z.infer<typeof entriesSchema>[number];

export function createInventory(database: PrismaClient) {
  const view = (loot: { id: string; name: string; entries: unknown }): LootView => ({
    id: loot.id, name: loot.name,
    entries: entriesSchema.parse(loot.entries).map(({ id, quantity, document }) => ({ id, quantity, name: document.name, rarity: document.rarity })),
  });
  return {
    async list(characterId: string): Promise<InventoryEntry[]> {
      const rows = await database.characterItem.findMany({ where: { characterId }, orderBy: { slot: 'asc' } });
      return rows.map((row) => {
        const document = itemDocument.parse(row.document);
        return { slot: row.slot, name: document.name, rarity: document.rarity, quantity: row.quantity };
      });
    },
    async move(characterId: string, from: number, to: number, split: boolean) {
      return database.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${characterId}::uuid FOR UPDATE`;
        const rows = await transaction.characterItem.findMany({ where: { characterId, slot: { in: [from, to] } } });
        const source = rows.find((row) => row.slot === from);
        const target = rows.find((row) => row.slot === to);
        if (!source || from === to) return 'No hay ningún objeto que mover.';
        const key = (slot: number) => ({ characterId_slot: { characterId, slot } });
        const doc = itemDocument.parse(source.document);
        const compatible = target && source.itemId === target.itemId && source.revision === target.revision;
        if (split) {
          if (source.quantity < 2) return 'Esta pila no se puede dividir.';
          if (target && !compatible) return 'Elige una casilla vacía o una pila del mismo objeto.';
          const amount = Math.min(Math.floor(source.quantity / 2), target ? doc.maxStack - target.quantity : doc.maxStack);
          if (amount <= 0) return 'La pila de destino está llena.';
          await transaction.characterItem.update({ where: key(from), data: { quantity: source.quantity - amount } });
          if (target) await transaction.characterItem.update({ where: key(to), data: { quantity: target.quantity + amount } });
          else await transaction.characterItem.create({ data: { ...source, slot: to, quantity: amount, document: source.document as Prisma.InputJsonValue } });
        } else if (compatible && target.quantity < doc.maxStack) {
          const amount = Math.min(source.quantity, doc.maxStack - target.quantity);
          await transaction.characterItem.update({ where: key(to), data: { quantity: target.quantity + amount } });
          if (amount === source.quantity) await transaction.characterItem.delete({ where: key(from) });
          else await transaction.characterItem.update({ where: key(from), data: { quantity: source.quantity - amount } });
        } else {
          await transaction.characterItem.deleteMany({ where: { characterId, slot: { in: [from, to] } } });
          await transaction.characterItem.create({ data: { ...source, slot: to, document: source.document as Prisma.InputJsonValue } });
          if (target) await transaction.characterItem.create({ data: { ...target, slot: from, document: target.document as Prisma.InputJsonValue } });
        }
        return '';
      });
    },
    async createLoot(characterId: string, stageId: string, x: number, y: number, name: string, loot: NonNullable<WorldMapManifest['npcs'][number]['loot']>) {
      const results = simulateLoot(loot.table);
      const entries: Entry[] = results.flatMap(({ itemId, quantity }) => {
        const item = loot.items.find((candidate) => candidate.id === itemId);
        return item ? [{ id: randomUUID(), itemId, quantity, revision: item.revision, document: item.document }] : [];
      });
      if (!entries.length) return null;
      const row = await database.characterLoot.create({ data: {
        id: randomUUID(), characterId, stageId, x, y, name,
        entries: entries as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + 120000),
      } });
      return view(row);
    },
    async nearby(characterId: string, stageId: string, x: number, y: number) {
      const rows = await database.characterLoot.findMany({ where: { characterId, stageId, expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' }, take: 100 });
      const row = rows.find((loot) => Math.hypot(loot.x - x, loot.y - y) <= 64 && entriesSchema.parse(loot.entries).length > 0);
      return row ? view(row) : null;
    },
    async take(characterId: string, stageId: string, x: number, y: number, lootId: string, entryId: string) {
      return database.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT "id" FROM "Character" WHERE "id" = ${characterId}::uuid FOR UPDATE`;
        await transaction.$queryRaw`SELECT "id" FROM "CharacterLoot" WHERE "id" = ${lootId}::uuid FOR UPDATE`;
        const row = await transaction.characterLoot.findFirst({ where: { id: lootId, characterId, stageId, expiresAt: { gt: new Date() } } });
        if (!row || Math.hypot(row.x - x, row.y - y) > 64) return { loot: null, message: 'El botín no está disponible o está demasiado lejos.' };
        const entries = entriesSchema.parse(row.entries);
        const index = entries.findIndex((entry) => entry.id === entryId);
        const entry = entries[index];
        if (!entry) return { loot: view(row), message: 'Ese objeto ya se ha recogido.' };
        const inventory = await transaction.characterItem.findMany({ where: { characterId }, orderBy: { slot: 'asc' } });
        let remaining = entry.quantity;
        for (const stack of inventory) {
          if (stack.itemId !== entry.itemId || stack.revision !== entry.revision || stack.quantity >= entry.document.maxStack) continue;
          const amount = Math.min(remaining, entry.document.maxStack - stack.quantity);
          if (amount) await transaction.characterItem.update({ where: { characterId_slot: { characterId, slot: stack.slot } }, data: { quantity: stack.quantity + amount } });
          remaining -= amount;
          if (!remaining) break;
        }
        const occupied = new Set(inventory.map((item) => item.slot));
        for (let slot = 0; slot < 24 && remaining > 0; slot += 1) {
          if (occupied.has(slot)) continue;
          const amount = Math.min(remaining, entry.document.maxStack);
          await transaction.characterItem.create({ data: { characterId, slot, itemId: entry.itemId, revision: entry.revision, quantity: amount, document: entry.document as Prisma.InputJsonValue } });
          remaining -= amount;
        }
        if (remaining === entry.quantity) return { loot: view(row), message: 'La mochila está llena.' };
        if (remaining) entries[index] = { ...entry, quantity: remaining };
        else entries.splice(index, 1);
        await transaction.characterLoot.update({ where: { id: row.id }, data: { entries: entries as Prisma.InputJsonValue } });
        return { loot: entries.length ? view({ ...row, entries }) : null, message: remaining ? 'La mochila está llena; queda botín pendiente.' : `Has recogido ${entry.document.name}.` };
      });
    },
  };
}
