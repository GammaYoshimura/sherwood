import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import { PNG } from 'pngjs';
import { io } from 'socket.io-client';
import { browser } from './http-browser.mjs';

const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studio = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';
const publishing = '/api/studio/world-map';
const slot = 'start';

test('publica versiones jugables y cruza portales entre salas sin duplicar personajes', { timeout: 20_000 }, async (t) => {
  const database = new PrismaClient();
  const previous = await database.activeWorldMap.findUnique({ where: { slot } });
  const tag = randomBytes(6).toString('hex');
  const email = `release-${tag}@example.invalid`;
  const password = randomBytes(16).toString('hex');
  const gameApi = browser(game);
  const staff = browser(studio);
  const sockets = [];
  let assetId, mapId, destinationId;
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    try {
      if (mapId) {
        await database.$transaction(async (tx) => {
          const ours = { slot, release: { mapId } };
          if (previous) await tx.activeWorldMap.updateMany({ where: ours, data: { releaseId: previous.releaseId } });
          else await tx.activeWorldMap.deleteMany({ where: ours });
          await tx.publishedWorldMap.deleteMany({ where: { mapId } });
          await tx.studioMap.deleteMany({ where: { id: { in: [mapId, destinationId].filter(Boolean) } } });
        });
      }
      if (assetId) {
        await database.studioAsset.delete({ where: { id: assetId } });
        await rm(join(process.env.STUDIO_ASSET_DIR, assetId), { recursive: true, force: true });
      }
      await database.user.deleteMany({ where: { email } });
    } finally { await database.$disconnect(); }
  });

  async function json(response, status = 200) {
    const fetched = await response;
    assert.equal(fetched.status, status, await fetched.clone().text());
    return await fetched.json();
  }

  const account = await json(gameApi.fetchApi('/api/auth/register', 'POST', { email, password }), 201);
  await database.user.update({ where: { id: account.id }, data: { role: 'GM' } });
  await json(staff.fetchApi('/api/studio/auth/login', 'POST', { email, password }));
  const draft = await json(staff.fetchApi('/api/studio/maps', 'POST',
    { name: `Entrada ${tag}`, width: 5, height: 4, tileSize: 16 }), 201);
  mapId = draft.id;
  const publish = (revision) => staff.fetchApi(`${publishing}/${mapId}`, 'POST', { revision });
  await json(publish(1), 403);
  await database.user.update({ where: { id: account.id }, data: { role: 'ADMIN' } });
  const source = PNG.sync.write(new PNG({ width: 32, height: 32 }));
  const asset = await json(staff.fetchApi('/api/studio/assets/upload?name=Tierra&category=tileset', 'POST', source), 201);
  assetId = asset.id;
  const save = (revision, map) => json(staff.fetchApi(`/api/studio/maps/${mapId}`, 'PUT', { revision, map }));
  const scan = structuredClone(draft.map);
  const spawn = { x: 1, y: 1 };
  scan.walls = [{ x: 4, y: 3, axis: 'y', height: 2, tile: { assetId, revision: asset.revision, frame: 0 } }];
  scan.layers.collision[spawn.y * scan.width + 2] = true;
  scan.spawns = [spawn];
  await save(1, scan);
  await json(publish(1), 409);
  assert.equal((await json(staff.fetchApi(publishing))).active?.id, previous?.releaseId);
  const first = await json(publish(2));
  const url = `/api/world/maps/${first.id}`;
  assert.deepEqual(await json(publish(2)), first);
  const manifest = await json(gameApi.fetchApi(url));
  assert.deepEqual(manifest.map, scan);
  assert.equal(manifest.tilesets[0].sha256, createHash('sha256').update(source).digest('hex'));
  const assetUrl = `${url}/assets/${assetId}/1`;
  assert.deepEqual(Buffer.from(await (await gameApi.fetchApi(assetUrl)).arrayBuffer()), source);
  await json(gameApi.fetchApi(`${url}/assets/${assetId}/2`), 404);
  assert.equal((await gameApi.fetchApi(`/api/studio/maps/${mapId}`)).status, 404);

  async function character(prefix) {
    return await json(gameApi.fetchApi('/api/characters', 'POST',
      { name: prefix + tag, classId: 'mage', spriteId: 'orchid' }), 201);
  }
  async function enter(profile) {
    const socket = io(game, {
      autoConnect: false, auth: { characterId: profile.id }, transports: ['websocket'], reconnection: false,
      extraHeaders: { Cookie: gameApi.header(), Origin: game },
    });
    sockets.push(socket);
    const joined = Promise.all([once(socket, 'worldMap'), once(socket, 'movementState'), once(socket, 'world')]);
    socket.connect();
    const [[releaseId, revision], [state], [world]] = await joined;
    return { socket, releaseId, revision, state, world };
  }
  function afterMove(socket, sequence) {
    return new Promise((resolve) => {
      const listener = (state) => {
        if (state.acknowledged !== sequence) return;
        socket.off('movementState', listener);
        resolve(state);
      };
      socket.on('movementState', listener);
    });
  }
  const walker = await character('A');
  const original = await enter(walker);
  assert.equal(original.releaseId, first.id);
  assert.equal(original.revision, 2);
  assert.deepEqual([original.state.x, original.state.y], [48, 48]);
  original.socket.emit('moveTo', { x: 80, y: 48, sequence: 1 });
  assert.equal((await afterMove(original.socket, 1)).rejected, 1);
  original.socket.emit('move', { x: 0, y: 1, sequence: 2 });
  const moved = await afterMove(original.socket, 2);
  original.socket.disconnect();
  for (let i = 0; i < 50; i += 1) {
    const position = await database.character.findUniqueOrThrow({
      where: { id: walker.id }, select: { positionMapId: true, positionX: true, positionY: true },
    });
    if (position.positionMapId === mapId && position.positionX === moved.x && position.positionY === moved.y) break;
    if (i === 49) assert.fail('Falta la ubicación del mapa publicado en PostgreSQL.');
    await sleep(20);
  }
  const reentered = await enter(walker);
  assert.deepEqual([reentered.state.x, reentered.state.y], [moved.x, moved.y]);

  scan.name = `Salida ${tag}`;
  scan.layers.collision[6] = true;
  scan.spawns = [{ x: 0, y: 0 }];
  await save(2, scan);
  assert.equal((await json(staff.fetchApi(publishing))).active.id, first.id);
  const file = join(process.env.STUDIO_ASSET_DIR, assetId, 'source.png');
  await rename(file, file + '.bak');
  try {
    assert.match((await json(publish(3), 422)).message, /Tierra/);
    assert.match((await json(gameApi.fetchApi(assetUrl), 503)).message, /Tierra/);
    assert.equal((await json(staff.fetchApi(publishing))).active.id, first.id);
  } finally { await rename(file + '.bak', file); }
  const [second, readings] = await Promise.all([
    json(publish(3)),
    Promise.all(Array.from({ length: 8 }, async () => {
      const { active } = await json(staff.fetchApi(publishing));
      return { active, content: await json(gameApi.fetchApi(`/api/world/maps/${active.id}`)) };
    })),
  ]);
  assert.notEqual(second.id, first.id);
  for (const { active, content } of readings) {
    assert.deepEqual(active, active.id === first.id ? first : second);
    assert.deepEqual(content.map, active.id === first.id ? manifest.map : scan);
  }
  assert.deepEqual(await json(gameApi.fetchApi(url)), manifest);
  const watcher = await character('B');
  const observer = await enter(watcher);
  assert.equal(observer.releaseId, second.id);
  assert.equal(observer.revision, 3);
  assert.deepEqual(observer.world.players.map(({ name }) => name), [`B${tag}`]);
  const [staying] = await once(reentered.socket, 'world');
  assert.deepEqual(staying.players.map(({ name }) => name), [`A${tag}`]);
  reentered.socket.disconnect();
  const updated = await enter(walker);
  assert.equal(updated.releaseId, second.id);
  assert.deepEqual([updated.state.x, updated.state.y], [16, 16]);

  const draftDestination = await json(staff.fetchApi('/api/studio/maps', 'POST',
    { name: `Destino ${tag}`, width: 3, height: 3, tileSize: 32 }), 201);
  destinationId = draftDestination.id;
  const destinationPath = `/api/studio/maps/${destinationId}`;
  const saveDestination = (revision, map) => json(staff.fetchApi(destinationPath, 'PUT', { revision, map }));
  const destination = draftDestination.map;
  scan.portals = [{ x: 0, y: 0, targetMapId: destinationId, targetX: 1, targetY: 1, facing: 'south' }];
  await save(3, scan);
  destination.layers.collision[4] = true;
  await saveDestination(1, destination);
  assert.match((await json(publish(4), 422)).message, /llegada transitable.*Destino.*\(1, 1\)/);
  assert.equal((await json(staff.fetchApi(publishing))).active.id, second.id);

  destination.layers.collision[4] = false;
  destination.portals.push({ x: 1, y: 1, targetMapId: mapId, targetX: 0, targetY: 0, facing: 'north' });
  await saveDestination(2, destination);
  const third = await json(publish(4));
  assert.deepEqual(await json(publish(4)), third);
  updated.socket.disconnect();
  observer.socket.disconnect();

  const crossing = await enter(walker);
  const originWatch = await enter(watcher);
  const local = await character('C');
  await database.character.update({ where: { id: local.id }, data: { positionMapId: destinationId, positionX: 16, positionY: 16 } });
  const destinationWatch = await enter(local);
  assert.equal(crossing.releaseId, third.id);
  assert.equal(destinationWatch.revision, 3);
  const frozen = `/api/world/maps/${destinationWatch.releaseId}`;
  assert.deepEqual((await json(gameApi.fetchApi(frozen))).map, destination);

  const denied = once(destinationWatch.socket, 'portalDenied');
  destinationWatch.socket.emit('usePortal');
  assert.deepEqual(await denied, ['outside']);

  async function counts(socket, expected) {
    for (let i = 0; i < 20; i += 1) {
      const [{ players }] = await once(socket, 'world');
      if (players.filter(({ id }) => id === walker.id).length === expected) return;
    }
    assert.fail(`No se observaron ${expected} copias del personaje.`);
  }
  await counts(originWatch.socket, 1);
  await counts(destinationWatch.socket, 0);
  const arrived = once(crossing.socket, 'worldMap');
  crossing.socket.emit('usePortal');
  assert.deepEqual(await arrived, [destinationWatch.releaseId, 3, { [mapId]: scan.name }]);
  await Promise.all([counts(originWatch.socket, 0), counts(destinationWatch.socket, 1)]);
  for (let i = 0; i < 3; i += 1) {
    const [atDoor] = await once(crossing.socket, 'movementState');
    assert.deepEqual([atDoor.x, atDoor.y], [48, 48]);
  }
  crossing.socket.disconnect();
  const inDestination = await enter(walker);
  assert.equal(inDestination.releaseId, destinationWatch.releaseId);
  assert.deepEqual([inDestination.state.x, inDestination.state.y], [48, 48]);
  const back = once(inDestination.socket, 'worldMap');
  inDestination.socket.emit('usePortal');
  assert.deepEqual(await back, [third.id, 4, { [destinationId]: destination.name }]);
  await Promise.all([counts(originWatch.socket, 1), counts(destinationWatch.socket, 0)]);

  await saveDestination(3, { ...destination, name: `Destino nuevo ${tag}` });
  assert.notEqual((await json(publish(4))).id, third.id);
  assert.deepEqual((await json(gameApi.fetchApi(frozen))).map, destination);
});
