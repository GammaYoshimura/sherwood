import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createInventory } from '../dist/inventory.js';

test('mover, dividir, apilar e intercambiar conserva los objetos incluso con solicitudes simultáneas', async (t) => {
  const db = new PrismaClient();
  const id = randomUUID();
  const user = await db.user.create({ data: { email: `${id}@example.invalid`, passwordHash: 'test' } });
  t.after(async () => { await db.user.delete({ where: { id: user.id } }); await db.$disconnect(); });
  const character = await db.character.create({ data: { userId: user.id, name: id, nameKey: id, classId: 'warrior', spriteId: 'amber' } });
  const doc = { name: 'Piel', description: '', rarity: 'common', icon: null, maxStack: 20, trade: 'tradeable', buyPrice: null, sellPrice: null, kind: 'material' };
  await db.characterItem.create({ data: { characterId: character.id, slot: 0, itemId: randomUUID(), revision: 1, quantity: 10, document: doc } });
  const inventory = createInventory(db);
  assert.equal(await inventory.move(character.id, 0, 1, true), '');
  assert.deepEqual((await inventory.list(character.id)).map(({ slot, quantity }) => [slot, quantity]), [[0, 5], [1, 5]]);
  await inventory.move(character.id, 0, 1, false);
  assert.deepEqual((await inventory.list(character.id)).map(({ slot, quantity }) => [slot, quantity]), [[1, 10]]);
  await db.characterItem.create({ data: { characterId: character.id, slot: 2, itemId: randomUUID(), revision: 1, quantity: 1, document: { ...doc, name: 'Colmillo' } } });
  await inventory.move(character.id, 1, 2, false);
  assert.deepEqual((await inventory.list(character.id)).map(({ slot, name }) => [slot, name]), [[1, 'Colmillo'], [2, 'Piel']]);
  await Promise.all([inventory.move(character.id, 2, 3, false), inventory.move(character.id, 2, 4, false)]);
  const items = await inventory.list(character.id);
  assert.equal(items.filter(({ name }) => name === 'Piel').reduce((n, item) => n + item.quantity, 0), 10);
  assert.equal(items.filter(({ name }) => name === 'Colmillo').length, 1);
});
