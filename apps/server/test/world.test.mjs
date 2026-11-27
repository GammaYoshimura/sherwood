import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { TREELINE, WORLD } from '@sherwood/shared';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { attachWorld, stepPlayer } from '../dist/world.js';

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
});

test('dos clientes reciben movimiento validado y la salida de una entidad', { timeout: 5000 }, async (t) => {
  const http = createServer();
  const server = new Server(http, { transports: ['websocket'] });
  server.use((socket, next) => {
    socket.data = {
      character: { id: socket.id, name: 'Demo', spriteId: 'amber', classId: 'warrior' },
      sessionId: socket.id,
      expiresAt: Date.now() + 5000,
    };
    next();
  });
  const stop = attachWorld(server);
  t.after(async () => { stop(); await server.close(); });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = `http://127.0.0.1:${http.address().port}`;

  const first = connect(url, { transports: ['websocket'], reconnection: false });
  const second = connect(url, { transports: ['websocket'], reconnection: false, forceNew: true });
  t.after(() => { first.disconnect(); second.disconnect(); });
  await Promise.all([once(first, 'connect'), once(second, 'connect')]);
  const watchedId = first.id;

  const initial = await observe(second, (players) => (
    players.some(({ id }) => id === watchedId) && players.some(({ id }) => id === second.id)
  ));
  const position = initial.find(({ id }) => id === watchedId);
  first.emit('move', { x: 20, y: 0 });
  for (let i = 0; i < 3; i += 1) {
    const [snapshot] = await once(second, 'world');
    assert.equal(snapshot.players.find(({ id }) => id === watchedId).x, position.x);
  }

  first.emit('move', { x: 1, y: 0 });
  await observe(second, (players) => players.some(({ id, x }) => id === watchedId && x > position.x));
  first.disconnect();
  await observe(second, (players) => players.every(({ id }) => id !== watchedId));
});

function observe(socket, matches) {
  return new Promise((resolve, reject) => {
    const listener = ({ players }) => {
      if (!matches(players)) return;
      clearTimeout(timer);
      socket.off('world', listener);
      resolve(players);
    };
    const timer = setTimeout(() => {
      socket.off('world', listener);
      reject(new Error('No llegó la instantánea esperada.'));
    }, 1200);
    socket.on('world', listener);
  });
}
