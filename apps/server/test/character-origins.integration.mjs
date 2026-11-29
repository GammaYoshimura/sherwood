import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';
import { browser } from './http-browser.mjs';

const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
test('la creación valida el origen publicado y conserva la posición inicial', { timeout: 15000 }, async (t) => {
  const db = new PrismaClient();
  const old = await db.activeWorldMap.findUnique({ where: { slot: 'start' } });
  const account = browser(game);
  const tag = randomBytes(5).toString('hex');
  const email = `origin-${tag}@example.invalid`;
  const factionId = randomUUID(), raceId = randomUUID(), classId = randomUUID(), mapId = randomUUID(), authorId = randomUUID();
  const map = { name: 'Origen de prueba', width: 4, height: 4, tileSize: 32,
    layers: { ground: Array(16).fill(null), detail: Array(16).fill(null), upper: Array(16).fill(null), collision: Array(16).fill(false) },
    zones: [], spawns: [], portals: [] };
  const origins = [{ id: factionId, name: 'Facción', description: '', races: [{
    id: raceId, name: 'Raza', description: '', start: { mapId, x: 1, y: 2 }, classes: [{ id: classId, name: 'Clase' }],
  }] }];
  const release = await db.publishedWorldMap.create({ data: {
    mapId, revision: 1, name: map.name, authorId, manifest: { map, tilesets: [] }, origins,
  } });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    try {
      if (old) await db.activeWorldMap.updateMany({ where: { slot: 'start', releaseId: release.id }, data: { releaseId: old.releaseId } });
      else await db.activeWorldMap.deleteMany({ where: { slot: 'start', releaseId: release.id } });
      await db.user.deleteMany({ where: { email } });
      await db.publishedWorldMap.delete({ where: { id: release.id } });
    } finally { await db.$disconnect(); }
  });
  await db.activeWorldMap.upsert({ where: { slot: 'start' }, create: { slot: 'start', releaseId: release.id }, update: { releaseId: release.id } });
  assert.equal((await account.fetchApi('/api/auth/register', 'POST', { email, password: randomBytes(16).toString('hex') })).status, 201);
  const catalog = await account.fetchApi('/api/character-origins');
  assert.deepEqual(await catalog.json(), origins);
  const body = { name: `Origen${tag}`, classId, spriteId: 'amber', factionId, raceId };
  assert.equal((await account.fetchApi('/api/characters', 'POST', { ...body, classId: randomUUID() })).status, 422);
  assert.equal((await account.fetchApi('/api/characters', 'POST', { ...body, factionId: randomUUID() })).status, 422);
  assert.equal((await account.fetchApi('/api/characters', 'POST', { ...body, classId: 'warrior' })).status, 422);
  const created = await account.fetchApi('/api/characters', 'POST', body);
  assert.equal(created.status, 201, await created.clone().text());
  const character = await created.json();
  const stored = await db.character.findUniqueOrThrow({ where: { id: character.id } });
  assert.deepEqual([stored.factionId, stored.raceId, stored.positionMapId, stored.positionX, stored.positionY],
    [factionId, raceId, mapId, 48, 80]);
  const socket = io(game, { autoConnect: false, auth: { characterId: character.id }, transports: ['websocket'],
    reconnection: false, extraHeaders: { Cookie: account.header(), Origin: game } });
  sockets.push(socket);
  const entered = Promise.all([once(socket, 'worldMap'), once(socket, 'movementState')]);
  socket.connect();
  const [[id], [position]] = await entered;
  assert.equal(id, release.id);
  assert.deepEqual([position.x, position.y], [48, 80]);
});
