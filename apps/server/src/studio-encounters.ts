import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { assetUpload, characterId, classDocument, classSave, factionDocument, factionSave, isWalkable, itemList, lootDocument, lootSave, mapDocument, mapGeometry, npcDocument, npcSave, questDocument, questSave, raceDocument, raceSave, skillDocument, skillSave, WORLD } from '@sherwood/shared';
import type { ClassDocument, FactionDocument, LootDocument, MapDocument, NpcDocument, QuestDocument, RaceDocument, SkillDocument } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { questReferenceError } from './studio-quests.js';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
type Notice = (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;
type Params = { Params: { id: string } };
const selection = { id: true, revision: true, document: true } as const;
const catalogs = [
  { kind: 'npc', path: '/api/studio/npcs', draft: npcDocument, save: npcSave },
  { kind: 'loot', path: '/api/studio/loot-tables', draft: lootDocument, save: lootSave },
  { kind: 'quest', path: '/api/studio/quests', draft: questDocument, save: questSave },
  { kind: 'class', path: '/api/studio/classes', draft: classDocument, save: classSave },
  { kind: 'skill', path: '/api/studio/skills', draft: skillDocument, save: skillSave },
  { kind: 'faction', path: '/api/studio/factions', draft: factionDocument, save: factionSave },
  { kind: 'race', path: '/api/studio/races', draft: raceDocument, save: raceSave },
];

export async function npcSpawnError(database: Prisma.TransactionClient, map: MapDocument) {
  if (!map.npcSpawns?.length) return;
  const ids = [...new Set(map.npcSpawns.map(({ npcId }) => npcId))];
  const records = await database.studioEncounter.findMany({
    where: { kind: 'npc', id: { in: ids } }, select: { id: true, name: true, document: true },
  });
  const npcs = new Map(records.map((npc) => [npc.id, npc]));
  for (const { npcId, x, y } of map.npcSpawns) {
    const record = npcs.get(npcId);
    const npc = npcDocument.safeParse(record?.document);
    if (!npc.success || npc.data.retired) {
      return `NPC ${record ? `«${record.name}» retirado` : 'inexistente'} en «${map.name}» (${x}, ${y}). Quita o sustituye esa aparición.`;
    }
  }
}

export function registerStudioEncounters(
  app: FastifyInstance, database: PrismaClient, protectOrigin: Notice, read: Guard, draft: Guard,
) {
  const reading = { onRequest: [protectOrigin, read] };
  const editing = { onRequest: [protectOrigin, draft], bodyLimit: 32 * 1024 };
  const missing = (reply: FastifyReply) => reply.code(404).send({ message: 'El borrador no existe.' });
  const conflict = (reply: FastifyReply) => reply.code(409).send({ message: 'Otro editor guardó una revisión. Reabre el borrador para cargarla.' });

  async function referenceError(database: Prisma.TransactionClient, document: NpcDocument | LootDocument | QuestDocument | ClassDocument | SkillDocument | FactionDocument | RaceDocument, id?: string) {
    if ('available' in document) {
      if (document.icon) {
        const version = await database.studioAssetRevision.findUnique({ where: { assetId_revision: document.icon }, select: { snapshot: true } });
        const icon = assetUpload.safeParse(version?.snapshot);
        if (!icon.success || icon.data.category !== 'icon') return 'Elige un icono de la biblioteca.';
      }
      if ('factionId' in document) {
        if (document.factionId && !await database.studioEncounter.findFirst({ where: { id: document.factionId, kind: 'faction' } })) return 'La facción seleccionada no existe.';
        const count = await database.studioEncounter.count({ where: { kind: 'class', id: { in: document.classIds } } });
        if (count !== document.classIds.length) return 'Una clase seleccionada no existe.';
        if (document.start) {
          const { mapId, x, y } = document.start;
          const record = await database.studioMap.findUnique({ where: { id: mapId }, select: { name: true, document: true } });
          const map = mapDocument.safeParse(record?.document);
          if (!map.success || x >= map.data.width || y >= map.data.height ||
            !isWalkable({ x: (x + 0.5) * WORLD.cell, y: (y + 0.5) * WORLD.cell }, mapGeometry(map.data))) {
            return `El inicio en «${record?.name ?? 'mapa inexistente'}» (${x}, ${y}) no es transitable.`;
          }
        }
      } else if (document.relations?.length) {
        for (const relation of document.relations) {
          if (relation.factionId === id) return 'Una facción no puede establecer una relación consigo misma.';
          const other = await database.studioEncounter.findFirst({ where: { id: relation.factionId, kind: 'faction' }, select: { name: true, document: true } });
          const parsed = factionDocument.safeParse(other?.document);
          if (!parsed.success) return 'Una facción relacionada no existe.';
          const reciprocal = parsed.data.relations?.find((entry) => entry.factionId === id);
          if (reciprocal && reciprocal.attitude !== relation.attitude) return `La relación con «${other!.name}» contradice la relación guardada en esa facción.`;
        }
      }
      return;
    }
    if ('effect' in document) return;
    if ('resource' in document) {
      if (!document.icon) return;
      const version = await database.studioAssetRevision.findUnique({
        where: { assetId_revision: document.icon }, select: { snapshot: true },
      });
      const icon = assetUpload.safeParse(version?.snapshot);
      return icon.success && icon.data.category === 'icon' ? undefined : 'Elige un icono de la biblioteca.';
    }
    if ('story' in document) return questReferenceError(database, document, id);
    if ('entries' in document) {
      const ids = [...new Set(document.entries.map(({ itemId }) => itemId))];
      const count = await database.studioItem.count({ where: { id: { in: ids } } });
      return count !== ids.length ? 'La tabla contiene un objeto que ya no existe.' : undefined;
    }
    if (document.sprite) {
      const { assetId, revision } = document.sprite;
      const version = await database.studioAssetRevision.findUnique({
        where: { assetId_revision: { assetId, revision } }, select: { snapshot: true },
      });
      const asset = assetUpload.safeParse(version?.snapshot);
      if (!asset.success || asset.data.category !== 'character') return 'Elige un sprite de personaje de la biblioteca.';
    }
    if (document.lootId && !await database.studioEncounter.findFirst({
      where: { id: document.lootId, kind: 'loot' }, select: { id: true },
    })) return 'La tabla de botín seleccionada no existe.';
  }

  for (const catalog of catalogs) {
    const { kind, path } = catalog;
    const isolation = ['quest', 'faction', 'race'].includes(kind) ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } : undefined;
    app.get(path, reading, async (request, reply) => {
      const query = itemList.safeParse(request.query);
      if (!query.success) return reply.code(400).send({ message: 'Revisa la búsqueda.' });
      const { q, page } = query.data;
      const limit = 24;
      const entries = await database.studioEncounter.findMany({
        where: { kind, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit + 1, select: selection,
      });
      return { entries: entries.slice(0, limit), hasMore: entries.length > limit };
    });

    app.get<Params>(`${path}/:id`, reading, async (request, reply) => {
      const id = characterId.safeParse(request.params.id);
      const entry = id.success ? await database.studioEncounter.findFirst({ where: { id: id.data, kind }, select: selection }) : null;
      return entry ?? missing(reply);
    });

    app.post(path, editing, async (request, reply) => {
      const parsed = catalog.draft.safeParse(request.body);
      if (!parsed.success) return reply.code(422).send({ message: parsed.error.issues[0]?.message ?? 'Revisa el borrador.' });
      const document = parsed.data;
      try {
        const saved = await database.$transaction(async (transaction) => {
          const error = await referenceError(transaction, document);
          if (error) return { error };
          return transaction.studioEncounter.create({
            data: {
              kind, name: document.name, document,
              revisions: { create: { revision: 1, authorId: request.studioAccount!.id, document } },
            }, select: selection,
          });
        }, isolation);
        return 'error' in saved ? reply.code(422).send({ message: saved.error }) : reply.code(201).send(saved);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return conflict(reply);
        throw error;
      }
    });

    app.put<Params>(`${path}/:id`, editing, async (request, reply) => {
      const id = characterId.safeParse(request.params.id);
      const current = id.success ? await database.studioEncounter.findFirst({ where: { id: id.data, kind }, select: { id: true, revision: true } }) : null;
      if (!current) return missing(reply);
      const parsed = catalog.save.safeParse(request.body);
      if (!parsed.success) return reply.code(422).send({ message: parsed.error.issues[0]?.message ?? 'Revisa el borrador.' });
      const { revision, document } = parsed.data;
      if (revision !== current.revision) return conflict(reply);
      try {
        const saved = await database.$transaction(async (transaction) => {
          const error = await referenceError(transaction, document, current.id);
          if (error) return { error };
          const result = await transaction.studioEncounter.updateMany({
            where: { id: current.id, revision }, data: { name: document.name, document, revision: revision + 1 },
          });
          if (!result.count) return null;
          await transaction.studioEncounterRevision.create({
            data: { encounterId: current.id, revision: revision + 1, authorId: request.studioAccount!.id, document },
          });
          return { id: current.id, revision: revision + 1, document };
        }, isolation);
        if (!saved) return conflict(reply);
        return 'error' in saved ? reply.code(422).send({ message: saved.error }) : saved;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return conflict(reply);
        throw error;
      }
    });
  }
}
