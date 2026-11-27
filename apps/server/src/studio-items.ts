import type { PrismaClient } from '@prisma/client';
import { assetUpload, characterId, itemDocument, itemList, itemRevision, itemSave } from '@sherwood/shared';
import type { ItemDocument } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
type Notice = (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;
type ItemParams = { Params: { id: string } };
const listing = { id: true, name: true, kind: true, rarity: true, revision: true } as const;
const selection = { id: true, revision: true, document: true } as const;

function record({ id, revision, document }: { id: string; revision: number; document: unknown }) {
  return { id, revision, item: document };
}

export function registerStudioItems(
  app: FastifyInstance, database: PrismaClient, protectOrigin: Notice, read: Guard, draft: Guard,
) {
  const prefix = '/api/studio/items';
  const reading = { onRequest: [protectOrigin, read] };
  const editing = { onRequest: [protectOrigin, draft], bodyLimit: 32 * 1024 };
  const notFound = (reply: FastifyReply) => reply.code(404).send({ message: 'La plantilla no existe.' });
  const conflict = (reply: FastifyReply) =>
    reply.code(409).send({ message: 'Otro editor guardó una revisión. Reabre la plantilla para cargarla.' });

  async function resourceError(item: ItemDocument) {
    const refs = [item.icon, 'appearance' in item ? item.appearance : null];
    for (const ref of refs) {
      if (!ref) continue;
      const { assetId, revision } = ref;
      const version = await database.studioAssetRevision.findUnique({
        where: { assetId_revision: { assetId, revision } }, select: { snapshot: true },
      });
      const asset = assetUpload.safeParse(version?.snapshot);
      if (!asset.success || asset.data.category !== 'icon') return 'Elige un icono o una apariencia de la biblioteca de iconos.';
    }
  }

  function create(item: ItemDocument, authorId: string) {
    const { name, kind, rarity } = item;
    return database.studioItem.create({
      data: {
        name, kind, rarity, document: item,
        revisions: { create: { revision: 1, authorId, document: item } },
      },
      select: selection,
    });
  }

  app.get(prefix, reading, async (request, reply) => {
    const parsed = itemList.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: 'Revisa la búsqueda de objetos.' });
    const { q, page } = parsed.data;
    const pageSize = 24;
    const items = await database.studioItem.findMany({
      where: q ? { name: { contains: q, mode: 'insensitive' } } : {},
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize, take: pageSize + 1, select: listing,
    });
    return { items: items.slice(0, pageSize), hasMore: items.length > pageSize };
  });

  app.get<ItemParams>(`${prefix}/:id`, reading, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const item = id.success ? await database.studioItem.findUnique({ where: { id: id.data }, select: selection }) : null;
    return item ? record(item) : notFound(reply);
  });

  app.post(prefix, editing, async (request, reply) => {
    const parsed = itemDocument.safeParse(request.body);
    if (!parsed.success) return reply.code(422).send({ message: parsed.error.issues[0]?.message ?? 'Revisa la ficha del objeto.' });
    const invalidResource = await resourceError(parsed.data);
    if (invalidResource) return reply.code(422).send({ message: invalidResource });
    return reply.code(201).send(record(await create(parsed.data, request.studioAccount!.id)));
  });

  app.put<ItemParams>(`${prefix}/:id`, editing, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const current = id.success ? await database.studioItem.findUnique({ where: { id: id.data }, select: { id: true, revision: true } }) : null;
    if (!current) return notFound(reply);
    const parsed = itemSave.safeParse(request.body);
    if (!parsed.success) return reply.code(422).send({ message: parsed.error.issues[0]?.message ?? 'Revisa la ficha del objeto.' });
    const { revision, item } = parsed.data;
    if (current.revision !== revision) return conflict(reply);
    const invalidResource = await resourceError(item);
    if (invalidResource) return reply.code(422).send({ message: invalidResource });
    const saved = await database.$transaction(async (transaction) => {
      const { name, kind, rarity } = item;
      const updated = await transaction.studioItem.updateMany({
        where: { id: current.id, revision }, data: { name, kind, rarity, revision: revision + 1, document: item },
      });
      if (!updated.count) return false;
      await transaction.studioItemRevision.create({
        data: { itemId: current.id, revision: revision + 1, authorId: request.studioAccount!.id, document: item },
      });
      return true;
    });
    return saved ? { id: current.id, revision: revision + 1, item } : conflict(reply);
  });

  app.post<ItemParams>(`${prefix}/:id/duplicate`, editing, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const original = id.success ? await database.studioItem.findUnique({ where: { id: id.data }, select: selection }) : null;
    if (!original) return notFound(reply);
    const parsed = itemRevision.safeParse(request.body);
    if (!parsed.success) return reply.code(422).send({ message: 'Indica la revisión que quieres duplicar.' });
    if (parsed.data.revision !== original.revision) return conflict(reply);
    const item = itemDocument.parse(original.document);
    const copy = { ...item, name: `${item.name.slice(0, 92).trimEnd()} (copia)` };
    return reply.code(201).send(record(await create(copy, request.studioAccount!.id)));
  });
}
