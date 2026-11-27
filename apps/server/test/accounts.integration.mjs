import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import { createClient } from 'redis';
import { io } from 'socket.io-client';

const origin = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const database = new PrismaClient();
const tag = randomBytes(5).toString('hex');
const email = index => `smoke-${tag}-${index}@example.invalid`;
const password = randomBytes(16).toString('hex');

function browser() {
  const cookies = new Map();
  const header = () => Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; ');
  async function fetchApi(path, method = 'GET', body) {
    const response = await fetch(origin + path, {
      method,
      headers: { Cookie: header(), Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    for (const setCookie of response.headers.getSetCookie()) {
      const [pair] = setCookie.split(';');
      const [name, value] = pair.split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  }
  return { cookies, header, fetchApi };
}

function character(name) {
  return { name, classId: 'mage', spriteId: 'orchid' };
}

function moveOnce(socket) {
  const moved = new Promise((resolve) => {
    const listener = (state) => {
      if (state.acknowledged !== 1) return;
      socket.off('movementState', listener);
      resolve({ x: state.x, y: state.y });
    };
    socket.on('movementState', listener);
  });
  socket.emit('move', { x: 1, y: 0, sequence: 1 });
  return moved;
}

async function verifySavedPosition(id, expected) {
  for (let attempt = 0; attempt < 130; attempt += 1) {
    const { positionX, positionY } = await database.character.findUniqueOrThrow({
      where: { id }, select: { positionX: true, positionY: true },
    });
    if (positionX === expected.x && positionY === expected.y) return;
    await sleep(50);
  }
  assert.fail('PostgreSQL no reflejó la última posición del personaje.');
}

test('cuentas, renovación, propiedad de personajes y sesión de juego', { timeout: 20_000 }, async (t) => {
  const first = browser();
  const second = browser();
  const sockets = [];
  const rateKey = 'sherwood:auth:login:email:' + createHash('sha256').update(email(1)).digest('hex');
  const cache = createClient({ url: process.env.REDIS_URL });
  cache.on('error', () => undefined);
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    try { await database.user.deleteMany({ where: { email: { in: [email(1), email(2)] } } }); }
    finally {
      await database.$disconnect();
      if (cache.isOpen) {
        await cache.del(rateKey);
        cache.destroy();
      }
    }
  });

  assert.equal((await first.fetchApi('/api/characters')).status, 401);
  assert.equal((await first.fetchApi('/api/auth/register', 'POST', { email: 'inválido', password })).status, 400);
  const accounts = await Promise.all([first, browser()].map((client) =>
    client.fetchApi('/api/auth/register', 'POST', { email: email(1).toUpperCase(), password })
  ));
  assert.deepEqual(accounts.map(({ status }) => status).sort(), [201, 409]);
  const privateUser = await database.user.findUniqueOrThrow({ where: { email: email(1) } });
  assert.equal(privateUser.role, 'PLAYER');
  assert.match(privateUser.passwordHash, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.notEqual(privateUser.passwordHash, password);
  assert.equal((await first.fetchApi('/api/auth/login', 'POST', { email: email(1), password: password + 'x' })).status, 401);
  assert.equal((await first.fetchApi('/api/auth/login', 'POST', { email: email(1), password })).status, 200);
  assert.equal((await second.fetchApi('/api/auth/register', 'POST', { email: email(2), password })).status, 201);

  const initialRefresh = first.cookies.get('sherwood_refresh');
  const stale = browser();
  stale.cookies.set('sherwood_refresh', initialRefresh);
  first.cookies.delete('sherwood_access');
  assert.equal((await first.fetchApi('/api/auth/session')).status, 401);
  assert.equal((await first.fetchApi('/api/auth/refresh', 'POST')).status, 200);
  assert.notEqual(first.cookies.get('sherwood_refresh'), initialRefresh);
  assert.equal((await stale.fetchApi('/api/auth/refresh', 'POST')).status, 401);
  assert.equal((await first.fetchApi('/api/auth/session')).status, 200);

  const created = await first.fetchApi('/api/characters', 'POST', character('A' + tag));
  assert.equal(created.status, 201);
  const profile = await created.json();
  assert.equal((await second.fetchApi('/api/characters', 'POST', character(('A' + tag).toUpperCase()))).status, 409);
  assert.deepEqual(await (await second.fetchApi('/api/characters')).json(), []);
  await second.fetchApi('/api/characters/' + profile.id, 'DELETE');
  assert.deepEqual(await (await first.fetchApi('/api/characters')).json(), [profile]);

  function connect(client, characterId, target = origin) {
    const socket = io(target, {
      autoConnect: false, auth: { characterId }, transports: ['websocket'], reconnection: false,
      extraHeaders: { Cookie: client.header(), Origin: target },
    });
    sockets.push(socket);
    return socket;
  }
  const outsider = connect(second, profile.id);
  const rejected = once(outsider, 'connect_error');
  outsider.connect();
  assert.equal((await rejected)[0].message, 'character');

  const original = connect(first, profile.id);
  const entered = once(original, 'world');
  original.connect();
  assert.equal((await entered)[0].players.find(({ id }) => id === profile.id).name, profile.name);
  const checkpoint = await moveOnce(original);
  assert.ok(checkpoint.x > 480);
  await verifySavedPosition(profile.id, checkpoint);
  const replacement = connect(first, profile.id);
  const replaced = once(original, 'worldClosed');
  const replacedWorld = once(replacement, 'world');
  replacement.connect();
  assert.deepEqual(await replaced, ['replaced']);
  assert.equal((await replacedWorld)[0].players.filter(({ id }) => id === profile.id).length, 1);

  const slots = await Promise.all(Array.from({ length: 4 }, (_, index) =>
    first.fetchApi('/api/characters', 'POST', character('B' + tag + index))
  ));
  assert.deepEqual(slots.map(({ status }) => status).sort(), [201, 201, 201, 409]);
  const closed = once(replacement, 'worldClosed');
  const oldAccess = first.cookies.get('sherwood_access');
  const exitPosition = await moveOnce(replacement);
  assert.ok(exitPosition.x > checkpoint.x);
  assert.equal((await first.fetchApi('/api/auth/logout', 'POST')).status, 204);
  assert.deepEqual(await closed, ['session']);
  await verifySavedPosition(profile.id, exitPosition);
  stale.cookies.set('sherwood_access', oldAccess);
  assert.equal((await stale.fetchApi('/api/characters')).status, 401);

  assert.equal((await first.fetchApi('/api/auth/login', 'POST', { email: email(1), password })).status, 200);
  assert.ok((await (await first.fetchApi('/api/characters')).json()).some(({ id }) => id === profile.id));
  if (process.env.SHERWOOD_FRESH_WORLD_URL) {
    const fresh = connect(first, profile.id, process.env.SHERWOOD_FRESH_WORLD_URL);
    const restored = once(fresh, 'movementState');
    fresh.connect();
    const [{ x, y }] = await restored;
    assert.deepEqual({ x, y }, exitPosition);
    fresh.disconnect();
  }
  assert.equal((await first.fetchApi('/api/characters/' + profile.id, 'DELETE')).status, 204);
  assert.equal((await first.fetchApi('/api/characters/' + profile.id, 'DELETE')).status, 204);
  assert.ok(!(await (await first.fetchApi('/api/characters')).json()).some(({ id }) => id === profile.id));

  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal((await first.fetchApi('/api/auth/login', 'POST', { email: email(1), password: password + 'x' })).status, 401);
  }
  const limited = await first.fetchApi('/api/auth/login', 'POST', { email: email(1), password });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('Retry-After')) > 0);
  await cache.connect();
  assert.equal(await cache.pExpire(rateKey, 10), 1);
  await sleep(50);
  assert.equal((await first.fetchApi('/api/auth/login', 'POST', { email: email(1), password })).status, 200);
});
