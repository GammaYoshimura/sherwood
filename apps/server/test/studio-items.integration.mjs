import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { formatCopper } from '@sherwood/shared';
import { PNG } from 'pngjs';
import { browser } from './http-browser.mjs';

const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studio = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';
const endpoint = '/api/studio/items';

test('plantillas privadas, tipos, iconos, precios y copias independientes', { timeout: 20_000 }, async (t) => {
  const database = new PrismaClient();
  const tag = randomBytes(6).toString('hex');
  const email = `item-editor-${tag}@example.invalid`;
  const password = randomBytes(20).toString('hex');
  const items = [];
  const assets = [];
  t.after(async () => {
    try {
      await database.studioItem.deleteMany({ where: { id: { in: items } } });
      await database.studioAsset.deleteMany({ where: { id: { in: assets } } });
      for (const id of assets) await rm(join(process.env.STUDIO_ASSET_DIR, id), { recursive: true, force: true });
      await database.user.deleteMany({ where: { email } });
    } finally { await database.$disconnect(); }
  });

  const gameClient = browser(game);
  const staff = browser(studio);
  assert.equal((await browser(studio).fetchApi(endpoint)).status, 401);
  assert.equal((await gameClient.fetchApi(endpoint)).status, 404);
  const signup = await gameClient.fetchApi('/api/auth/register', 'POST', { email, password });
  assert.equal(signup.status, 201);
  const { id: authorId } = await signup.json();
  await database.user.update({ where: { id: authorId }, data: { role: 'GM' } });
  assert.equal((await staff.fetchApi('/api/studio/auth/login', 'POST', { email, password })).status, 200);

  const png = PNG.sync.write(new PNG({ width: 24, height: 24 }));
  const upload = async (category) => {
    const response = await staff.fetchApi(`/api/studio/assets/upload?name=${tag}&category=${category}`, 'POST', png);
    assert.equal(response.status, 201);
    const { id: assetId, revision } = await response.json();
    assets.push(assetId);
    return { assetId, revision };
  };
  const icon = await upload('icon');
  const tileset = await upload('tileset');
  const base = {
    name: `Pieza ${tag}`, description: 'Hecha para los caminos del claro.', rarity: 'rare',
    icon, maxStack: 1, trade: 'bound', buyPrice: 11142, sellPrice: 64,
  };
  const armor = {
    ...base, kind: 'armor', slot: 'chest',
    bonuses: { strength: 3, intellect: 2, stamina: 7, armor: 13, attackSpeed: 5 },
    requirements: { classId: 'warrior', minLevel: 3 },
    appearance: { ...icon, offsetX: -2, offsetY: 4 },
  };
  const create = (item) => staff.fetchApi(endpoint, 'POST', item);
  for (const invalid of [
    { ...armor, maxStack: 0 }, { ...armor, slot: 'mainHand' }, { ...armor, icon: tileset },
    { ...armor, icon: { assetId: randomUUID(), revision: 1 } }, { ...armor, buyPrice: 4.25 },
    { ...armor, kind: 'quest' }, { ...armor, requirements: { classId: 'unknown', minLevel: 0 } },
  ]) assert.equal((await create(invalid)).status, 422);

  async function insert(item) {
    const response = await create(item);
    assert.equal(response.status, 201, await response.clone().text());
    const result = await response.json();
    items.push(result.id);
    assert.equal(result.revision, 1);
    assert.deepEqual(result.item, item);
    assert.deepEqual(await (await staff.fetchApi(`${endpoint}/${result.id}`)).json(), result);
    return result;
  }
  const original = await insert(armor);
  assert.equal(formatCopper(original.item.buyPrice), '1 o 11 p 42 c');
  assert.equal(formatCopper(original.item.sellPrice), '64 c');
  assert.equal(formatCopper(0), '0 c');
  await insert({ ...armor, name: `Arma ${tag}`, kind: 'weapon', slot: 'twoHand', rarity: 'epic' });
  await insert({
    ...base, name: `Poción ${tag}`, kind: 'consumable', rarity: 'common', maxStack: 15, trade: 'tradeable',
    effect: { kind: 'heal', amount: 40, cooldownSeconds: 18 },
  });
  await insert({ ...base, name: `Mineral ${tag}`, kind: 'material', rarity: 'legendary', maxStack: 50 });
  await insert({ ...base, name: `Sello ${tag}`, kind: 'quest', trade: 'quest', buyPrice: null, sellPrice: null });
  const results = await (await staff.fetchApi(`${endpoint}?q=${tag.toUpperCase()}`)).json();
  assert.deepEqual(results.items.map((item) => item.kind).sort(), ['armor', 'consumable', 'material', 'quest', 'weapon']);
  assert.deepEqual([...new Set(results.items.map((item) => item.rarity))].sort(), ['common', 'epic', 'legendary', 'rare']);

  const itemPath = `${endpoint}/${original.id}`;
  const copyResponse = await staff.fetchApi(`${itemPath}/duplicate`, 'POST', { revision: 1 });
  assert.equal(copyResponse.status, 201);
  const copy = await copyResponse.json();
  items.push(copy.id);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy.item, { ...armor, name: armor.name + ' (copia)' });
  const changed = { ...copy.item, rarity: 'legendary', bonuses: { ...copy.item.bonuses, intellect: 18 } };
  const copyPath = `${endpoint}/${copy.id}`;
  const [first, second] = await Promise.all([
    staff.fetchApi(copyPath, 'PUT', { revision: 1, item: changed }),
    staff.fetchApi(copyPath, 'PUT', { revision: 1, item: changed }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  assert.deepEqual(await (await staff.fetchApi(copyPath)).json(), { id: copy.id, revision: 2, item: changed });
  assert.deepEqual(await (await staff.fetchApi(itemPath)).json(), original);
  const history = await database.studioItemRevision.findMany({ where: { itemId: copy.id }, orderBy: { revision: 'asc' } });
  assert.deepEqual(history.map(({ revision, authorId: editor, document }) => [revision, editor, document]),
    [[1, authorId, copy.item], [2, authorId, changed]]);
});
