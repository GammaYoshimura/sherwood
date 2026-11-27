import { PrismaClient } from '@prisma/client';
import type { ClientEvents, ServerEvents } from '@sherwood/shared';
import Fastify from 'fastify';
import { createClient } from 'redis';
import { Server } from 'socket.io';
import { attachWorld } from './world.js';

const app = Fastify({ logger: true });
const database = new PrismaClient();
const redis = createClient({
  url: process.env.REDIS_URL,
  disableOfflineQueue: true,
  socket: { connectTimeout: 2000 },
});
redis.on('error', (error) => app.log.warn({ err: error }, 'Fallo de Redis'));
void redis.connect().catch((error: unknown) => app.log.error({ err: error }, 'Redis no disponible'));

const io = new Server<ClientEvents, ServerEvents>(app.server, {
  serveClient: false,
  transports: ['websocket'],
  maxHttpBufferSize: 1024,
});
const stopWorld = attachWorld(io);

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
  io.disconnectSockets(true);
  io.engine.close();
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
