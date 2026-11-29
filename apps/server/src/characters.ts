import type { PrismaClient } from '@prisma/client';
import { CHARACTER_LIMIT, characterId, characterInput, CLASSES, originCatalog, WORLD } from '@sherwood/shared';
import type { FastifyInstance } from 'fastify';
import type { registerAuth } from './auth.js';
import { isUniqueConflict } from './database.js';

export const characterFields = { id: true, name: true, classId: true, spriteId: true, factionId: true, raceId: true } as const;

export function registerCharacters(
  app: FastifyInstance,
  database: PrismaClient,
  auth: Awaited<ReturnType<typeof registerAuth>>,
  onDelete: (characterId: string) => void,
) {
  const options = { onRequest: auth.protectOrigin, preHandler: auth.requireSession };

  app.get('/api/character-origins', options, async () => {
    const active = await database.activeWorldMap.findUnique({ where: { slot: 'start' }, select: { release: { select: { origins: true } } } });
    return originCatalog.parse(active?.release.origins ?? []);
  });

  app.get('/api/characters', options, (request) => database.character.findMany({
    where: { userId: request.accountSession!.user.id },
    select: characterFields,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  }));

  app.post('/api/characters', options, async (request, reply) => {
    const parsed = characterInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message });
    const userId = request.accountSession!.user.id;
    try {
      const character = await database.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
        const count = await transaction.character.count({ where: { userId } });
        if (count >= CHARACTER_LIMIT) return null;
        const { raceId, factionId, classId, ...rest } = parsed.data;
        const active = await transaction.activeWorldMap.findUnique({ where: { slot: 'start' }, select: { release: { select: { origins: true } } } });
        const catalog = originCatalog.parse(active?.release.origins ?? []);
        const faction = catalog.find((entry) => entry.id === factionId);
        const race = faction?.races.find((entry) => entry.id === raceId);
        if (catalog.length ? !race?.classes.some((entry) => entry.id === classId)
          : Boolean(raceId || factionId || !(classId in CLASSES))) return { invalid: true } as const;
        return transaction.character.create({
          data: { ...rest, classId, userId, nameKey: rest.name.toLowerCase(),
            ...(race && faction ? { raceId: race.id, factionId: faction.id, positionMapId: race.start.mapId,
              positionX: (race.start.x + 0.5) * WORLD.cell, positionY: (race.start.y + 0.5) * WORLD.cell } : {}) },
          select: characterFields,
        });
      });
      if (!character) return reply.code(409).send({ message: `Puedes tener hasta ${CHARACTER_LIMIT} personajes.` });
      if ('invalid' in character) return reply.code(422).send({ message: 'La combinación de facción, raza y clase no está disponible. Actualiza la selección.' });
      return reply.code(201).send(character);
    } catch (error) {
      if (isUniqueConflict(error)) return reply.code(409).send({ message: 'Ese nombre de personaje ya está en uso.' });
      throw error;
    }
  });

  app.delete<{ Params: { id: string } }>('/api/characters/:id', options, async (request, reply) => {
    const parsed = characterId.safeParse(request.params.id);
    if (!parsed.success) return reply.code(400).send({ message: 'Personaje inválido.' });
    const deleted = await database.character.deleteMany({
      where: { id: parsed.data, userId: request.accountSession!.user.id },
    });
    if (deleted.count) onDelete(parsed.data);
    return reply.code(204).send();
  });
}
