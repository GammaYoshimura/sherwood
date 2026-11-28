import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { assetEdit, characterId, gridSize, mapCreate, mapListQuery, studioRevisionParam, mapSave, emptyMap, TILE_LAYERS, tileKey } from '@sherwood/shared';
import type { MapDocument, Tile } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { npcSpawnError } from './studio-encounters.js';
import { questZoneRemovalError, zoneSummary } from './studio-quests.js';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
type Notice = (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;
const summary = { id: true, name: true, width: true, height: true, tileSize: true, revision: true } as const;
const tilesetSnapshot = assetEdit.pick({ category: true, metadata: true });

async function tileError(database: PrismaClient, map: MapDocument) {
  const references = new Map<string, Tile>();
  for (const layer of TILE_LAYERS) {
    for (const tile of map.layers[layer]) {
      if (!tile) continue;
      const key = tileKey(tile);
      if ((references.get(key)?.frame ?? -1) < tile.frame) references.set(key, tile);
    }
  }
  const tiles = [...references.values()];
  // Bound the number of query parameters when a draft uses many different tilesets.
  for (let offset = 0; offset < tiles.length; offset += 256) {
    const batch = tiles.slice(offset, offset + 256);
    const versions = await database.studioAssetRevision.findMany({
      where: { OR: batch.map(({ assetId, revision }) => ({ assetId, revision })) },
      select: { assetId: true, revision: true, snapshot: true, asset: { select: { width: true, height: true } } },
    });
    const counts = new Map<string, number>();
    for (const version of versions) {
      const snapshot = tilesetSnapshot.safeParse(version.snapshot);
      if (snapshot.success && snapshot.data.category === 'tileset') {
        const { columns, rows } = gridSize(version.asset.width, version.asset.height, snapshot.data.metadata.grid);
        counts.set(tileKey(version), columns * rows);
      }
    }
    if (batch.some((tile) => tile.frame >= (counts.get(tileKey(tile)) ?? 0))) {
      return 'El mapa contiene una baldosa que no existe en la revisión indicada de su tileset.';
    }
  }
}

async function portalError(database: Prisma.TransactionClient, id: string, map: MapDocument) {
  const ids = [...new Set(map.portals.map((portal) => portal.targetMapId))].filter((target) => target !== id);
  const destinations = ids.length ? await database.studioMap.findMany({
    where: { id: { in: ids } }, select: { id: true, width: true, height: true },
  }) : [];
  const dimensions = new Map(destinations.map((destination) => [destination.id, destination]));
  dimensions.set(id, { id, width: map.width, height: map.height });
  for (const portal of map.portals) {
    const target = dimensions.get(portal.targetMapId);
    if (!target || portal.targetX >= target.width || portal.targetY >= target.height) {
      return `El portal en (${portal.x}, ${portal.y}) tiene un destino fuera del mapa o inexistente.`;
    }
  }
}

async function croppedDestinationError(database: Prisma.TransactionClient, id: string, map: MapDocument) {
  const sources = await database.studioMap.findMany({
    where: { id: { not: id }, document: { path: ['portals'], array_contains: [{ targetMapId: id }] } },
    select: { name: true, document: true },
  });
  for (const source of sources) {
    const { portals } = source.document as MapDocument;
    const portal = portals.find((entry) => entry.targetMapId === id && (entry.targetX >= map.width || entry.targetY >= map.height));
    if (portal) {
      return `Un portal de «${source.name}» apunta a (${portal.targetX}, ${portal.targetY}), fuera del nuevo tamaño.`;
    }
  }
}

export function registerStudioMaps(
  app: FastifyInstance, database: PrismaClient, protectOrigin: Notice, read: Guard, draft: Guard,
) {
  const prefix = '/api/studio/maps';
  const reading = { onRequest: [protectOrigin, read] };
  const editing = { onRequest: [protectOrigin, draft] };

  app.get(prefix, reading, async (request, reply) => {
    const parsed = mapListQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: 'La página solicitada no es válida.' });
    const size = 50;
    const maps = await database.studioMap.findMany({
      select: summary, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      skip: (parsed.data.page - 1) * size, take: size + 1,
    });
    return { maps: maps.slice(0, size), hasMore: maps.length > size };
  });

  app.get('/api/studio/quest-zones', reading, async (request, reply) => {
    const parsed = mapListQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: 'Revisa la página de zonas.' });
    const size = 30;
    const maps = await database.studioMap.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (parsed.data.page - 1) * size, take: size + 1,
      select: { id: true, name: true, document: true },
    });
    return { maps: maps.slice(0, size).map(zoneSummary).filter(({ zones }) => zones.length), hasMore: maps.length > size };
  });

  app.post(prefix, editing, async (request, reply) => {
    const settings = mapCreate.safeParse(request.body);
    if (!settings.success) return reply.code(400).send({ message: 'Revisa el nombre, las dimensiones y el tamaño de la baldosa.' });
    const map = emptyMap(settings.data);
    const record = await database.studioMap.create({
      data: {
        ...settings.data, document: map,
        revisions: { create: { revision: 1, authorId: request.studioAccount!.id, document: map } },
      },
      select: { id: true, revision: true },
    });
    return reply.code(201).send({ ...record, map });
  });

  app.get<{ Params: { id: string } }>(`${prefix}/:id`, reading, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const record = id.success ? await database.studioMap.findUnique({ where: { id: id.data } }) : null;
    if (!record) return reply.code(404).send({ message: 'El mapa no existe.' });
    return { id: record.id, revision: record.revision, map: record.document };
  });

  app.put<{ Params: { id: string } }>(`${prefix}/:id`, { ...editing, bodyLimit: 1_500_000 }, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const current = id.success ? await database.studioMap.findUnique({ where: { id: id.data }, select: summary }) : null;
    if (!current) return reply.code(404).send({ message: 'El mapa no existe.' });
    const parsed = mapSave.safeParse(request.body);
    if (!parsed.success) return reply.code(422).send({
      message: parsed.error.issues[0]?.message ?? 'Revisa los datos del mapa.',
    });
    const { map, revision } = parsed.data;
    if (current.tileSize !== map.tileSize) {
      return reply.code(422).send({ message: 'El tamaño de la baldosa se fija al crear el mapa.' });
    }
    const conflict = () => reply.code(409).send({ message: 'Otro editor guardó una revisión. Vuelve a abrir el mapa para cargarla.' });
    if (current.revision !== revision) return conflict();
    const invalidTile = await tileError(database, map);
    if (invalidTile) return reply.code(422).send({ message: invalidTile });

    const shrinking = map.width < current.width || map.height < current.height;
    try {
      // Portal edits and crops must validate against the same serial order.
      const result = await database.$transaction(async (transaction) => {
        const invalidPortal = await portalError(transaction, current.id, map);
        const error = invalidPortal ?? await npcSpawnError(transaction, map) ?? await questZoneRemovalError(transaction, current.id, map) ??
          (shrinking ? await croppedDestinationError(transaction, current.id, map) : undefined);
        if (error) return { error };

        const updated = await transaction.studioMap.updateMany({
          where: { id: current.id, revision },
          data: { name: map.name, width: map.width, height: map.height, revision: revision + 1, document: map },
        });
        if (!updated.count) return null;
        await transaction.studioMapRevision.create({
          data: { mapId: current.id, revision: revision + 1, authorId: request.studioAccount!.id, document: map },
        });
        return { id: current.id, revision: revision + 1, map };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (result === null) return conflict();
      if (result.error) return reply.code(422).send({ message: result.error });
      return result;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        return reply.code(409).send({ message: 'Coincidieron cambios en los mapas. Vuelve a intentar guardar o reabre el borrador si cambió su revisión.' });
      }
      throw error;
    }
  });

  app.get<{ Params: { id: string; revision: string } }>('/api/studio/map-revisions/:revision/maps/:id.json', reading,
    async (request, reply) => {
      const id = characterId.safeParse(request.params.id);
      const revision = studioRevisionParam.safeParse(request.params.revision);
      const record = id.success && revision.success ? await database.studioMapRevision.findUnique({
        where: { mapId_revision: { mapId: id.data, revision: revision.data } },
      }) : null;
      if (!record) return reply.code(404).send({ message: 'La revisión del mapa no existe.' });
      return reply.type('application/json').header('Content-Disposition', `attachment; filename="${record.mapId}.json"`)
        .send(record.document);
    });
}
