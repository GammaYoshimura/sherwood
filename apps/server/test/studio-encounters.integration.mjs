import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { simulateLoot } from '@sherwood/shared';
import { PNG } from 'pngjs';
import { browser } from './http-browser.mjs';

const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studio = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';
const npcs = '/api/studio/npcs';
const loot = '/api/studio/loot-tables';
const maps = '/api/studio/maps';
const items = '/api/studio/items';

test('NPC, botín de precisión y apariciones versionadas', { timeout: 20000 }, async (t) => {
  const database = new PrismaClient();
  const tag = randomBytes(6).toString('hex');
  const email = `encounter-${tag}@example.invalid`;
  const password = randomBytes(20).toString('hex');
  const created = { maps: [], encounters: [], items: [], assets: [] };
  t.after(async () => {
    try {
      await database.studioMap.deleteMany({ where: { id: { in: created.maps } } });
      await database.studioEncounter.deleteMany({ where: { id: { in: created.encounters } } });
      await database.studioItem.deleteMany({ where: { id: { in: created.items } } });
      await database.studioAsset.deleteMany({ where: { id: { in: created.assets } } });
      for (const asset of created.assets) await rm(join(process.env.STUDIO_ASSET_DIR, asset), { recursive: true, force: true });
      await database.user.deleteMany({ where: { email } });
    } finally { await database.$disconnect(); }
  });
  const gameClient = browser(game);
  const staff = browser(studio);
  assert.equal((await browser(studio).fetchApi(npcs)).status, 401);
  assert.equal((await browser(studio).fetchApi(loot)).status, 401);
  assert.equal((await gameClient.fetchApi(npcs)).status, 404);
  const signup = await gameClient.fetchApi('/api/auth/register', 'POST', { email, password });
  assert.equal(signup.status, 201);
  const author = await signup.json();
  await database.user.update({ where: { id: author.id }, data: { role: 'GM' } });
  assert.equal((await staff.fetchApi('/api/studio/auth/login', 'POST', { email, password })).status, 200);

  async function insert(path, body, destination) {
    const response = await staff.fetchApi(path, 'POST', body);
    assert.equal(response.status, 201, await response.clone().text());
    const value = await response.json();
    destination.push(value.id);
    return value;
  }
  const image = PNG.sync.write(new PNG({ width: 32, height: 32 }));
  const sprite = await insert(`/api/studio/assets/upload?name=${tag}&category=character`, image, created.assets);
  const firstItem = await insert(items, {
    name: `Cobre ${tag}`, kind: 'material', description: '', icon: null, rarity: 'common',
    trade: 'tradeable', maxStack: 20, buyPrice: null, sellPrice: null,
  }, created.items);
  const other = await insert(items, { ...firstItem.item, name: `Estaño ${tag}` }, created.items);
  const table = {
    name: `Botín ${tag}`, entries: [
      { itemId: firstItem.id, chance: 1, min: 1, max: 2, group: null },
      { itemId: other.id, chance: 10000, min: 2, max: 3, group: null },
      { itemId: firstItem.id, chance: 3500, min: 1, max: 1, group: 'metal' },
      { itemId: other.id, chance: 6500, min: 4, max: 5, group: 'metal' },
    ],
  };
  const invalid = (doc) => staff.fetchApi(loot, 'POST', doc);
  for (const entries of [
    [{ ...table.entries[0], min: 3, max: 2 }],
    [{ ...table.entries[0], itemId: randomUUID() }],
    [table.entries[2], { ...table.entries[3], chance: 6501 }],
  ]) assert.equal((await invalid({ ...table, entries })).status, 422);
  const savedTable = await insert(loot, table, created.encounters);
  assert.deepEqual((await (await staff.fetchApi(`${loot}/${savedTable.id}`)).json()).document, table);
  const rolls = [0.00005, 0.99, 0.99, 0, 0.8, 0.99];
  assert.deepEqual(simulateLoot(table, () => rolls.shift()), [
    { itemId: firstItem.id, quantity: 2 }, { itemId: other.id, quantity: 2 }, { itemId: other.id, quantity: 5 },
  ]);

  const vendor = {
    name: `Vendedor ${tag}`, title: 'Tendero', sprite: { assetId: sprite.id, revision: sprite.revision },
    faction: 'friendly', level: 3, health: 90, mana: 35, attack: 4, armor: 7,
    behavior: { kind: 'stationary' }, lootId: null, retired: false,
  };
  const guard = { ...vendor, name: `Vigía ${tag}`, faction: 'neutral', behavior: { kind: 'patrol', speed: 2, waitSeconds: 1 } };
  const bandit = {
    ...vendor, name: `Enemigo ${tag}`, faction: 'hostile', lootId: savedTable.id,
    behavior: { kind: 'aggressive', speed: 3, perception: 2.5, leash: 5.5 },
  };
  for (const doc of [
    { ...vendor, health: 0 }, { ...bandit, behavior: { ...bandit.behavior, leash: 1 } },
    { ...vendor, sprite: { assetId: randomUUID(), revision: 1 } }, { ...bandit, lootId: randomUUID() },
  ]) assert.equal((await staff.fetchApi(npcs, 'POST', doc)).status, 422);
  const ordered = [];
  for (const document of [vendor, guard, bandit]) {
    const saved = await insert(npcs, document, created.encounters);
    ordered.push(saved);
    assert.deepEqual(await (await staff.fetchApi(`${npcs}/${saved.id}`)).json(), saved);
    assert.deepEqual(saved.document, document);
  }
  const [sellerNpc, patrolNpc, enemyNpc] = ordered;
  const npcList = await (await staff.fetchApi(`${npcs}?q=${tag}`)).json();
  assert.equal(npcList.entries.length, 3);
  assert.equal((await staff.fetchApi(`${loot}/${enemyNpc.id}`)).status, 404);

  const map = await insert(maps, { name: `Mapa ${tag}`, width: 8, height: 8, tileSize: 32 }, created.maps);
  const edited = structuredClone(map.map);
  edited.layers.collision[2] = true;
  const spawn = (id, x, y, patrol = []) => ({ npcId: id, x, y, respawnSeconds: 55, maxAlive: 3, patrol });
  edited.npcSpawns = [
    spawn(sellerNpc.id, 1, 2),
    spawn(patrolNpc.id, 4, 4, [{ x: 5, y: 4 }, { x: 5, y: 5 }, { x: 4, y: 5 }]),
    spawn(enemyNpc.id, 6, 6),
  ];
  const path = `${maps}/${map.id}`;
  const save = (document, revision = 1) => staff.fetchApi(path, 'PUT', { revision, map: document });
  const blocked = await save({ ...edited, npcSpawns: [spawn(sellerNpc.id, 2, 0)] });
  assert.equal(blocked.status, 422);
  assert.match((await blocked.json()).message, /\(2, 0\)/);
  const unavailable = await save({ ...edited, npcSpawns: [spawn(savedTable.id, 1, 1)] });
  assert.equal(unavailable.status, 422);
  assert.match((await unavailable.json()).message, /NPC inexistente.*\(1, 1\)/);
  const saved = await save(edited);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.deepEqual((await (await staff.fetchApi(path)).json()).map, edited);
  const exported = await staff.fetchApi(`/api/studio/map-revisions/2/maps/${map.id}.json`);
  assert.deepEqual((await exported.json()).npcSpawns, edited.npcSpawns);
  const retired = await staff.fetchApi(`${npcs}/${enemyNpc.id}`, 'PUT', { revision: 1, document: { ...bandit, retired: true } });
  assert.equal(retired.status, 200);
  const affected = await save(edited, 2);
  assert.equal(affected.status, 422);
  assert.match((await affected.json()).message, /retirado.*Mapa.*\(6, 6\)/);
  const resolved = await save({ ...edited, npcSpawns: edited.npcSpawns.slice(0, 2) }, 2);
  assert.equal(resolved.status, 200);
});
