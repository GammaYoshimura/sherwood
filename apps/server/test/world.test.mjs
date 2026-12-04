import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { emptyMap, interpolatePosition, isWalkable, mapGeometry, SIMULATION_HZ, SPAWN, stepPlayer, TREELINE, WORLD } from '@sherwood/shared';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { findPath, followPath } from '../dist/path.js';
import { attachWorld } from '../dist/world.js';

test('las diagonales conservan la velocidad y los árboles bloquean el paso', () => {
  const tree = TREELINE[0];
  const spawn = { id: 'a', x: 480, y: 288 };
  const straight = { ...spawn };
  const diagonal = { ...spawn };
  stepPlayer(straight, { x: 1, y: 0 });
  stepPlayer(diagonal, { x: 1, y: 1 });
  assert.ok(Math.abs((straight.x - spawn.x) - Math.hypot(diagonal.x - spawn.x, diagonal.y - spawn.y)) < 1e-8);

  const player = { id: 'b', x: tree.x - WORLD.playerRadius, y: tree.y + 32 };
  stepPlayer(player, { x: 1, y: 1 });
  assert.equal(player.x, tree.x - WORLD.playerRadius);
  assert.ok(player.y > tree.y + 32);

  const second = { ...SPAWN };
  for (let i = 0; i < SIMULATION_HZ; i += 1) stepPlayer(second, { x: 1, y: 0 });
  assert.equal(second.x - SPAWN.x, WORLD.speed);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const position = { ...SPAWN };
    for (let i = 0; i < 150; i += 1) stepPlayer(position, { x, y });
    assert.ok(isWalkable(position));
    const axis = x ? 'x' : 'y';
    const limit = x + y < 0 ? WORLD.playerRadius : (x ? WORLD.width : WORLD.height) - WORLD.playerRadius;
    assert.ok(Math.abs(position[axis] - limit) < WORLD.speed / SIMULATION_HZ);
  }
});

test('una ruta rodea los árboles sin atravesar sus esquinas y termina en el destino', () => {
  const start = { x: 480, y: 288 };
  const target = { x: 144, y: 112 };
  const path = findPath(start, target);
  assert.ok(path.length > 1);
  assert.deepEqual(path.at(-1), target);
  assert.equal(findPath(start, { x: 300, y: 160 }), null);
  const position = { ...start };
  for (let i = 0; i < 100 && path.length; i += 1) {
    const before = { ...position };
    followPath(position, path);
    assert.ok(Math.hypot(position.x - before.x, position.y - before.y) <= WORLD.speed / SIMULATION_HZ + 1e-8);
    assert.ok(isWalkable(position));
  }
  assert.deepEqual(position, target);
  assert.deepEqual(interpolatePosition(start, target, 0.5), { x: 312, y: 200 });
});

test('un muro bloquea las teclas y la ruta por clic cruza solo por el hueco', () => {
  const map = emptyMap({ name: 'Patio', width: 6, height: 5, tileSize: 32 });
  map.walls = [0, 1, 2, 3, 5].map((x) => ({ x, y: 2, axis: 'x', height: 2, tile: null }));
  const geometry = mapGeometry(map);
  const start = { x: 48, y: 48 };
  const target = { x: 48, y: 112 };
  const manual = { ...start };
  for (let i = 0; i < SIMULATION_HZ; i += 1) stepPlayer(manual, { x: 0, y: 1 }, geometry);
  assert.ok(manual.y < 64);
  const path = findPath(start, target, geometry);
  assert.ok(path.length > 2);
  const walker = { ...start };
  while (path.length) {
    followPath(walker, path);
    assert.ok(isWalkable(walker, geometry));
    if (Math.abs(walker.y - 64) < 14) assert.ok(walker.x >= 140 && walker.x <= 148);
  }
  assert.deepEqual(walker, target);
  map.walls.push({ x: 4, y: 2, axis: 'x', height: 1, tile: null });
  assert.equal(findPath(start, target, mapGeometry(map)), null);
});

test('dos clientes observan la ruta, su cancelación y la posición tras reconectar', { timeout: 6000 }, async (t) => {
  const http = createServer();
  const server = new Server(http, { transports: ['websocket'] });
  const saved = new Map();
  server.use((socket, next) => {
    socket.data = {
      character: { id: socket.handshake.auth.id, name: 'Demo', spriteId: 'amber', classId: 'warrior' },
      sessionId: socket.id,
      expiresAt: Date.now() + 5000,
      position: saved.get(socket.handshake.auth.id) ?? SPAWN,
    };
    next();
  });
  const stop = attachWorld(server, (id, position) => saved.set(id, position), () => {});
  t.after(async () => { stop(); await server.close(); });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = `http://127.0.0.1:${http.address().port}`;

  const first = connect(url, { auth: { id: 'primero' }, transports: ['websocket'], reconnection: false });
  const second = connect(url, { auth: { id: 'segundo' }, transports: ['websocket'], reconnection: false, forceNew: true });
  t.after(() => { first.disconnect(); second.disconnect(); });
  await Promise.all([once(first, 'connect'), once(second, 'connect')]);
  const watchedId = 'primero';
  const initial = await observe(second, 'world', ({ players }) => (
    players.some(({ id }) => id === watchedId) && players.some(({ id }) => id === 'segundo')
  ));
  assert.equal(initial.players.find(({ id }) => id === watchedId).x, SPAWN.x);
  first.emit('move', { x: 20, y: 0, sequence: 999 });
  first.emit('moveTo', { x: 300, y: 160, sequence: 1 });
  const rejected = await observe(first, 'movementState', ({ rejected }) => rejected === 1);
  assert.equal(rejected.x, SPAWN.x);

  const target = { x: 840, y: SPAWN.y };
  first.emit('moveTo', { ...target, sequence: 2 });
  await observe(first, 'movementState', ({ destination }) => destination?.x === target.x);
  await observe(second, 'world', ({ players }) => players.some(({ id, x }) => id === watchedId && x > SPAWN.x));
  first.emit('move', { x: 0, y: 1, sequence: 3 });
  const cancelled = await observe(first, 'movementState', ({ acknowledged }) => acknowledged === 3);
  assert.equal(cancelled.destination, null);
  assert.ok(cancelled.y > SPAWN.y);
  first.emit('move', { x: 1, y: 0, sequence: 3 });
  first.emit('moveTo', { ...target, sequence: 2 });
  for (let i = 0; i < 3; i += 1) assert.deepEqual((await once(first, 'movementState'))[0], cancelled);

  first.disconnect();
  await observe(second, 'world', ({ players }) => players.every(({ id }) => id !== watchedId));
  assert.deepEqual(saved.get(watchedId), { x: cancelled.x, y: cancelled.y });
  const reconnected = once(first, 'movementState');
  first.connect();
  assert.deepEqual((await reconnected)[0], { ...cancelled, acknowledged: 0 });
});

test('el servidor incorpora y retira a los jugadores al cruzar el área de proximidad', { timeout: 6000 }, async (t) => {
  const http = createServer();
  const server = new Server(http, { transports: ['websocket'] });
  server.use((socket, next) => {
    const id = socket.handshake.auth.id;
    socket.data = {
      character: { id, name: id, spriteId: 'amber', classId: 'warrior' },
      sessionId: socket.id,
      expiresAt: Date.now() + 5000,
      position: { x: id === 'caminante' ? 100 : 895, y: SPAWN.y },
    };
    next();
  });
  const stop = attachWorld(server, () => {}, () => {});
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = `http://127.0.0.1:${http.address().port}`;
  const options = { transports: ['websocket'], reconnection: false, forceNew: true };
  const walker = connect(url, { ...options, auth: { id: 'caminante' } });
  const watcher = connect(url, { ...options, auth: { id: 'vigía' } });
  t.after(async () => { walker.disconnect(); watcher.disconnect(); stop(); await server.close(); });
  await Promise.all([once(walker, 'connect'), once(watcher, 'connect')]);

  const initial = await observe(watcher, 'world', ({ players }) => players.some(({ id }) => id === 'vigía'));
  assert.deepEqual(initial.players.map(({ id }) => id), ['vigía']);
  walker.emit('moveTo', { x: 160, y: SPAWN.y, sequence: 1 });
  const joined = await observe(watcher, 'world', ({ players }) => players.some(({ id }) => id === 'caminante'));
  assert.ok(joined.players.find(({ id }) => id === 'caminante').x >= 127);
  await observe(walker, 'movementState', ({ x, destination }) => x === 160 && !destination);

  walker.emit('moveTo', { x: 100, y: SPAWN.y, sequence: 2 });
  await observe(watcher, 'world', ({ players }) => players.every(({ id }) => id !== 'caminante'));
  const own = await observe(walker, 'movementState', ({ x, acknowledged }) => x < 127 && acknowledged === 2);
  assert.equal(own.y, SPAWN.y);
});

test('dos jugadores ven el mismo salto y pulsar otra vez en el aire no reinicia la animación', { timeout: 6000 }, async (t) => {
  const http = createServer();
  const server = new Server(http, { transports: ['websocket'] });
  server.use((socket, next) => {
    const id = socket.handshake.auth.id;
    socket.data = {
      character: { id, name: id, spriteId: 'amber', classId: 'warrior' },
      sessionId: socket.id, expiresAt: Date.now() + 5000, position: SPAWN,
    };
    next();
  });
  const stop = attachWorld(server, () => {}, () => {});
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = `http://127.0.0.1:${http.address().port}`;
  const options = { transports: ['websocket'], reconnection: false, forceNew: true };
  const actor = connect(url, { ...options, auth: { id: 'actor' } });
  const spectator = connect(url, { ...options, auth: { id: 'espectador' } });
  t.after(async () => { actor.disconnect(); spectator.disconnect(); stop(); await server.close(); });
  await Promise.all([once(actor, 'connect'), once(spectator, 'connect')]);

  const own = (world) => world.players.find(({ id }) => id === 'actor');
  const random = t.mock.method(Math, 'random', () => 0.1);
  const views = [actor, spectator].map((socket) => observe(socket, 'world', (world) => Boolean(own(world)?.jump)));
  actor.emit('jump');
  const [source, seen] = (await Promise.all(views)).map(own);
  assert.equal(source.jump.kind, 'hop');
  assert.deepEqual(seen.jump, source.jump);
  for (let i = 0; i < 3; i += 1) actor.emit('jump');
  const [next] = await once(spectator, 'world');
  assert.deepEqual(own(next).jump, source.jump);
  await observe(spectator, 'world', (world) => Boolean(own(world) && !own(world).jump));
  assert.deepEqual([seen.x, seen.y], [SPAWN.x, SPAWN.y]);

  random.mock.mockImplementation(() => 0.9);
  const flipped = observe(spectator, 'world', (world) => own(world)?.jump?.kind === 'flip');
  actor.emit('jump');
  assert.ok(own(await flipped).jump.tick > source.jump.tick);
});

test('un reinicio conserva la posición y el mapa del personaje conectado', { timeout: 8000 }, async (t) => {
  const map = emptyMap({ name: 'Zona', width: 10, height: 8, tileSize: 32 });
  map.spawns = [{ x: 1, y: 1 }];
  const stage = { id: 'release', mapId: 'map', revision: 1, name: map.name, geometry: mapGeometry(map), portals: [], npcSpawns: [], npcs: [] };
  let stored = { x: 80, y: 80, mapId: 'map' };
  const open = async () => {
    const http = createServer();
    const server = new Server(http, { transports: ['websocket'] });
    server.use((socket, next) => {
      socket.data = { character: { id: 'actor', name: 'Actor', spriteId: 'amber', classId: 'warrior' },
        sessionId: socket.id, expiresAt: Date.now() + 10000, position: { ...stored },
        world: { entry: stage, stages: new Map([['map', stage]]) } };
      next();
    });
    const stop = attachWorld(server, (_id, position) => { stored = { ...position }; }, () => {});
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const client = connect(`http://127.0.0.1:${http.address().port}`, { transports: ['websocket'], reconnection: false });
    await once(client, 'connect');
    return { client, stop, server };
  };
  const first = await open();
  t.after(() => first.client.disconnect());
  const moved = observe(first.client, 'movementState', ({ x }) => x > 110);
  first.client.emit('moveTo', { x: 180, y: 80, sequence: 1 });
  await moved;
  first.stop();
  const checkpoint = { ...stored };
  assert.equal(checkpoint.mapId, 'map');
  assert.ok(checkpoint.x > 110);
  first.client.disconnect();
  await first.server.close();

  const second = await open();
  t.after(async () => { second.stop(); second.client.disconnect(); await second.server.close(); });
  const restored = await observe(second.client, 'movementState', () => true);
  assert.equal(restored.x, checkpoint.x);
  assert.equal(restored.y, checkpoint.y);
});

test('el enemigo no se cura durante el combate y el guerrero genera ira al golpear y recibir daño', { timeout: 8000 }, async (t) => {
  const map = emptyMap({ name: 'Combate', width: 8, height: 8, tileSize: 32 });
  map.spawns = [{ x: 2, y: 2 }];
  const stage = {
    id: 'release', mapId: 'map', revision: 1, name: map.name, geometry: mapGeometry(map), portals: [],
    npcSpawns: [{ npcId: 'wolf', x: 2, y: 2, respawnSeconds: 30, maxAlive: 1, patrol: [] }],
    npcs: [{ id: 'wolf', name: 'Lobo', faction: 'hostile', health: 100, attack: 4, armor: 0,
      attackRange: 1, chaseSeconds: 1, returnSpeed: 3, behavior: { kind: 'aggressive', speed: 2, perception: 3, leash: 7 }, loot: null }],
  };
  const http = createServer();
  const server = new Server(http, { transports: ['websocket'] });
  server.use((socket, next) => {
    socket.data = { character: { id: 'guerrero', name: 'Guerrero', spriteId: 'amber', classId: 'warrior' },
      sessionId: socket.id, expiresAt: Date.now() + 10000, position: { x: 80, y: 80, mapId: 'map' },
      world: { entry: stage, stages: new Map([['map', stage]]) } };
    next();
  });
  const stop = attachWorld(server, () => {}, () => {});
  t.after(async () => { stop(); await server.close(); });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const player = connect(`http://127.0.0.1:${http.address().port}`, { transports: ['websocket'], reconnection: false });
  t.after(() => player.disconnect());
  await once(player, 'connect');
  await observe(player, 'world', ({ npcs }) => npcs.length > 0);
  const dealt = observe(player, 'movementState', ({ resource }) => resource === 10);
  player.emit('attackNpc', { x: 2, y: 2 });
  await dealt;
  await observe(player, 'movementState', ({ resource, health }) => resource >= 15 && health < 100);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const state = await observe(player, 'world', ({ npcs }) => npcs.length > 0);
  assert.equal(state.npcs[0].health, 90);
  assert.equal(state.npcs[0].alive, true);
});

function observe(socket, event, matches) {
  return new Promise((resolve, reject) => {
    const listener = (message) => {
      if (!matches(message)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(message);
    };
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error('No llegó la instantánea esperada.'));
    }, 1200);
    socket.on(event, listener);
  });
}
