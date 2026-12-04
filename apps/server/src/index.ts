import { PrismaClient } from '@prisma/client';
import { characterId } from '@sherwood/shared';
import type { ClientEvents, ServerEvents } from '@sherwood/shared';
import Fastify from 'fastify';
import { createClient } from 'redis';
import { Server } from 'socket.io';
import { originMatches, registerAuth } from './auth.js';
import { characterFields, registerCharacters } from './characters.js';
import { createPositionStore } from './positions.js';
import { registerStudio } from './studio.js';
import { attachWorld } from './world.js';
import type { WorldSocketData } from './world.js';
import { createWorldMaps, registerWorldMapContent } from './world-maps.js';
import { createInventory } from './inventory.js';

const app = Fastify({ logger: true, trustProxy: (_address, hop) => hop === 0, bodyLimit: 16 * 1024 });
const database = new PrismaClient();
const positions = createPositionStore(database);
const activeMap = createWorldMaps(database);
const redis = createClient({
  url: process.env.REDIS_URL,
  disableOfflineQueue: true,
  socket: { connectTimeout: 2000 },
});
redis.on('error', (error) => app.log.warn({ err: error }, 'Fallo de Redis'));
void redis.connect().catch((error: unknown) => app.log.error({ err: error }, 'Redis no disponible'));

const io = new Server<ClientEvents, ServerEvents, Record<string, never>, WorldSocketData>(app.server, {
  serveClient: false,
  transports: ['websocket'],
  maxHttpBufferSize: 1024,
});

const auth = await registerAuth(app, database, redis, (sessionId) => {
  const sockets = io.in(`session:${sessionId}`);
  sockets.emit('worldClosed', 'session');
  sockets.disconnectSockets();
});
registerStudio(app, database, auth);
registerWorldMapContent(app, database);
registerCharacters(app, database, auth, (id) => {
  const sockets = io.in(`character:${id}`);
  sockets.emit('worldClosed', 'deleted');
  sockets.disconnectSockets();
});

io.use(async (socket, next) => {
  const { headers } = socket.request;
  const protocol = headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  if (!originMatches(headers.origin, protocol, headers.host)) {
    return next(new Error('origin'));
  }
  try {
    const session = await auth.socketSession(headers.cookie);
    if (!session) return next(new Error('session'));
    const id = characterId.safeParse(socket.handshake.auth.characterId);
    if (!id.success) return next(new Error('character'));
    // A reconnect can arrive while a disconnect checkpoint is still being written.
    // Read the character only after the pending position writes have completed.
    await positions.flush();
    const character = await database.character.findUnique({
      where: { id: id.data, userId: session.user.id },
      select: { ...characterFields, positionX: true, positionY: true, positionMapId: true },
    });
    if (!character) return next(new Error('character'));
    const { positionX, positionY, positionMapId, ...profile } = character;
    socket.data = {
      character: profile,
      position: { x: positionX, y: positionY, mapId: positionMapId ?? undefined },
      world: await activeMap(),
      sessionId: session.id,
      expiresAt: session.expiresAt.getTime(),
    };
    return next();
  } catch (error) {
    app.log.error(error);
    return next(new Error('unavailable'));
  }
});
function flushPositions() {
  return positions.flush().catch((error: unknown) => app.log.error(error, 'No se pudieron guardar las posiciones'));
}
const stopWorld = attachWorld(io, positions.remember, () => { void flushPositions(); }, createInventory(database));

app.get('/health/live', () => ({ status: 'ok' }));
app.get('/health/ready', async (_request, reply) => {
  const results = await Promise.allSettled([
    database.$queryRaw`SELECT 1`,
    redis.ping(),
  ]);
  const [postgres, cache] = results.map((item) => item.status === 'fulfilled');
  const ready = postgres && cache;
  return reply.code(ready ? 200 : 503).send({
    status: ready ? 'ready' : 'unavailable',
    postgres,
    redis: cache,
  });
});

app.addHook('preClose', async () => {
  stopWorld();
  io.engine.close();
  await flushPositions();
});
app.addHook('onClose', async () => {
  if (redis.isOpen) redis.destroy();
  await database.$disconnect();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().catch((error: unknown) => {
      app.log.error(error);
      process.exitCode = 1;
    });
  });
}

try {
  await app.listen({ host: '0.0.0.0', port: 2567 });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
