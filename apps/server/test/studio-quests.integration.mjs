import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { browser } from './http-browser.mjs';

const api = '/api/studio/quests';
const maps = '/api/studio/maps';
const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studio = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';

function blank(name) {
  return {
    name, story: '', minLevel: 1, startNpcId: null, endNpcId: null, prerequisiteIds: [], objectives: [],
    rewards: { xp: 0, copper: 0, fixed: [], choices: [] }, dialogue: { entryId: null, nodes: [] },
  };
}

test('misiones privadas, objetivos, elecciones de diálogo y referencias coherentes', { timeout: 20000 }, async (t) => {
  const database = new PrismaClient();
  const tag = randomBytes(6).toString('hex');
  const email = `quest-editor-${tag}@example.invalid`;
  const password = randomBytes(20).toString('hex');
  const fixture = { encounters: [], maps: [], items: [] };
  t.after(async () => {
    try {
      await database.studioEncounter.deleteMany({ where: { id: { in: fixture.encounters } } });
      await database.studioMap.deleteMany({ where: { id: { in: fixture.maps } } });
      await database.studioItem.deleteMany({ where: { id: { in: fixture.items } } });
      await database.user.deleteMany({ where: { email } });
    } finally { await database.$disconnect(); }
  });
  const gameClient = browser(game);
  const staff = browser(studio);
  assert.equal((await browser(studio).fetchApi(api)).status, 401);
  assert.equal((await browser(studio).fetchApi('/api/studio/quest-zones')).status, 401);
  assert.equal((await gameClient.fetchApi(api)).status, 404);
  const signed = await gameClient.fetchApi('/api/auth/register', 'POST', { email, password });
  assert.equal(signed.status, 201);
  const author = await signed.json();
  await database.user.update({ where: { id: author.id }, data: { role: 'GM' } });
  assert.equal((await staff.fetchApi('/api/studio/auth/login', 'POST', { email, password })).status, 200);
  async function post(path, body, group) {
    const response = await staff.fetchApi(path, 'POST', body);
    assert.equal(response.status, 201, await response.clone().text());
    const saved = await response.json();
    fixture[group].push(saved.id);
    return saved;
  }
  const create = (quest) => post(api, quest, 'encounters');
  const put = (id, rev, document) => staff.fetchApi(`${api}/${id}`, 'PUT', { revision: rev, document });
  const npc = (name, faction) => post('/api/studio/npcs', {
    name: `${name} ${tag}`, title: '', sprite: null, faction, level: 2, health: 55, mana: 0, attack: 3, armor: 1,
    behavior: { kind: 'stationary' }, lootId: null, retired: false,
  }, 'encounters');
  const firstNpc = await npc('Aldeano', 'friendly');
  const otherNpc = await npc('Vigía', 'neutral');
  const enemy = await npc('Saqueador', 'hostile');
  const item = (name) => post('/api/studio/items', {
    name: `${name} ${tag}`, description: '', kind: 'material', rarity: 'common', icon: null, maxStack: 20,
    trade: 'tradeable', buyPrice: null, sellPrice: null,
  }, 'items');
  const required = await item('Brezo');
  const rewardA = await item('Cobre');
  const rewardB = await item('Estaño');

  async function withZone(name, npcId, area) {
    const entry = await post(maps, { name: `${name} ${tag}`, width: 8, height: 6, tileSize: 32 }, 'maps');
    const map = { ...entry.map, zones: area ? [area] : [], npcSpawns: [{ npcId, x: 2, y: 2, respawnSeconds: 30, maxAlive: 1, patrol: [] }] };
    const saved = await staff.fetchApi(`${maps}/${entry.id}`, 'PUT', { revision: 1, map });
    assert.equal(saved.status, 200);
    return saved.json();
  }
  const zone = { id: randomUUID(), name: 'Linde', x: 2, y: 1, width: 4, height: 3, kind: 'transition', priority: 2 };
  const village = await withZone('Aldea', firstNpc.id);
  const forest = await withZone('Bosque', otherNpc.id, zone);
  const zoneList = await (await staff.fetchApi('/api/studio/quest-zones')).json();
  assert.deepEqual(zoneList.maps.find(({ id }) => id === forest.id)?.zones, [zone]);
  assert.ok(!zoneList.maps.some(({ id }) => id === village.id));

  const entryId = randomUUID(), trail = randomUUID(), returnId = randomUUID();
  const entry = {
    id: entryId, name: 'Aviso en la aldea', texts: { available: 'El bosque necesita ayuda.', inProgress: 'Busca al vigía.', ready: 'Cuéntame qué has visto.' },
    responses: [{ text: 'Tomar el sendero', destination: trail }, { text: 'Preguntar por el regreso', destination: returnId }],
  };
  const document = {
    ...blank(`Huellas ${tag}`), story: 'Investiga las huellas del bosque.', minLevel: 4,
    startNpcId: firstNpc.id, endNpcId: otherNpc.id,
    objectives: [
      { id: randomUUID(), kind: 'defeat', npcId: enemy.id, quantity: 3 },
      { id: randomUUID(), kind: 'collect', itemId: required.id, quantity: 2, consume: true },
      { id: randomUUID(), kind: 'talk', npcId: otherNpc.id, nodeId: trail },
      { id: randomUUID(), kind: 'explore', mapId: forest.id, zoneId: zone.id },
    ],
    rewards: { xp: 140, copper: 2350, fixed: [{ itemId: required.id, quantity: 1 }],
      choices: [{ itemId: rewardA.id, quantity: 1 }, { itemId: rewardB.id, quantity: 2 }] },
    dialogue: { entryId, nodes: [entry,
      { id: trail, name: 'Sendero', texts: { available: 'Sigue el camino.', inProgress: '', ready: '' }, responses: [{ text: 'Despedirse', destination: 'close' }] },
      { id: returnId, name: 'Regreso', texts: { available: 'Vuelve con el vigía.', inProgress: '', ready: '' }, responses: [] },
    ] },
  };
  const badBranch = structuredClone(document);
  badBranch.dialogue.nodes[0].responses[1].destination = '';
  const missing = await staff.fetchApi(api, 'POST', badBranch);
  assert.equal(missing.status, 422);
  assert.match((await missing.json()).message, /respuesta 2 del nodo «Aviso en la aldea»/);
  const enemyMismatch = structuredClone(document);
  enemyMismatch.objectives[0].npcId = firstNpc.id;
  assert.equal((await staff.fetchApi(api, 'POST', enemyMismatch)).status, 422);
  const badZone = structuredClone(document);
  badZone.objectives[3].zoneId = randomUUID();
  assert.equal((await staff.fetchApi(api, 'POST', badZone)).status, 422);
  const badQuantity = structuredClone(document);
  badQuantity.objectives[1].quantity = 0;
  assert.equal((await staff.fetchApi(api, 'POST', badQuantity)).status, 422);

  const first = await create(document);
  assert.deepEqual(await (await staff.fetchApi(`${api}/${first.id}`)).json(), { id: first.id, revision: 1, document });
  const second = await create({ ...blank(`Rastro ${tag}`), prerequisiteIds: [first.id] });
  const third = await create({ ...blank(`Bosque ${tag}`), prerequisiteIds: [second.id] });
  const circular = await put(first.id, 1, { ...document, prerequisiteIds: [third.id] });
  assert.equal(circular.status, 422);
  assert.match((await circular.json()).message, /Huellas.* → Bosque.* → Rastro.* → Huellas/);
  const removal = await staff.fetchApi(`${maps}/${forest.id}`, 'PUT', { revision: forest.revision, map: { ...forest.map, zones: [] } });
  assert.equal(removal.status, 422);
  assert.match((await removal.json()).message, /La misión «Huellas/);
  const edited = { ...document, minLevel: 5, story: 'Revisa las señales.' };
  assert.deepEqual(await (await put(first.id, 1, edited)).json(), { id: first.id, revision: 2, document: edited });
  assert.equal((await put(first.id, 1, document)).status, 409);
  const list = (await (await staff.fetchApi(`${api}?q=${tag}`)).json()).entries;
  assert.equal(list.length, 3);
  assert.deepEqual(list.find(({ id }) => id === second.id)?.document.prerequisiteIds, [first.id]);

  const a = await create(blank(`Concurrente A ${tag}`));
  const b = await create(blank(`Concurrente B ${tag}`));
  const results = await Promise.all([
    put(a.id, 1, { ...a.document, prerequisiteIds: [b.id] }),
    put(b.id, 1, { ...b.document, prerequisiteIds: [a.id] }),
  ]);
  const codes = results.map(({ status }) => status).sort();
  assert.equal(codes[0], 200);
  assert.ok([409, 422].includes(codes[1]));
});
