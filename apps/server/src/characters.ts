import type { PrismaClient } from '@prisma/client';
import { CHARACTER_LIMIT, characterId, characterInput } from '@sherwood/shared';
import type { FastifyInstance } from 'fastify';
import type { registerAuth } from './auth.js';
import { isUniqueConflict } from './database.js';

export const characterFields = { id: true, name: true, classId: true, spriteId: true } as const;

export function registerCharacters(
  app: FastifyInstance,
  database: PrismaClient,
  auth: Awaited<ReturnType<typeof registerAuth>>,
  onDelete: (characterId: string) => void,
) {
  const options = { onRequest: auth.protectOrigin, preHandler: auth.requireSession };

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
        return transaction.character.create({
          data: { ...parsed.data, userId, nameKey: parsed.data.name.toLowerCase() },
          select: characterFields,
        });
      });
      if (!character) return reply.code(409).send({ message: `Puedes tener hasta ${CHARACTER_LIMIT} personajes.` });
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
