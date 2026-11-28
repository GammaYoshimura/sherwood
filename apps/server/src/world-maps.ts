import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import {
  assetEdit, characterId, gridSize, mapDocument, mapGeometry, publishWorldMap,
  studioRevisionParam, TILE_LAYERS, tileKey, worldMapManifest,
} from '@sherwood/shared';
import type { MapDocument, Tile, WorldGeometry, WorldTileset } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PNG } from 'pngjs';
import { studioAssetRoot } from './studio-assets.js';

const slot = 'start';
const worldPath = '/api/world/maps';
const studioPath = '/api/studio/world-map';
const summary = { id: true, mapId: true, revision: true, name: true, publishedAt: true } as const;
const snapshot = assetEdit.pick({ name: true, category: true, metadata: true });
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const source = (assetId: string) => readFile(join(studioAssetRoot, assetId, 'source.png'));
type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
type Notice = (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;

export interface WorldStage {
  id: string;
  mapId: string;
  revision: number;
  geometry: WorldGeometry;
}

async function prepareTilesets(database: PrismaClient, map: MapDocument) {
  const references = new Map<string, Tile>();
  for (const layer of TILE_LAYERS) {
    for (const tile of map.layers[layer]) {
      if (tile && (references.get(tileKey(tile))?.frame ?? -1) < tile.frame) references.set(tileKey(tile), tile);
    }
  }
  const needed = [...references.values()];
  const tilesets: WorldTileset[] = [];
  const hashes = new Map<string, string>();
  for (let offset = 0; offset < needed.length; offset += 128) {
    const batch = needed.slice(offset, offset + 128);
    const records = await database.studioAssetRevision.findMany({
      where: { OR: batch.map(({ assetId, revision }) => ({ assetId, revision })) },
      select: { assetId: true, revision: true, snapshot: true, asset: { select: { width: true, height: true } } },
    });
    const versions = new Map(records.map((record) => [tileKey(record), record]));
    for (const tile of batch) {
      const version = versions.get(tileKey(tile));
      const metadata = snapshot.safeParse(version?.snapshot);
      if (!version || !metadata.success || metadata.data.category !== 'tileset') {
        return { error: `Falta la revisión ${tile.revision} del conjunto de teselas ${tile.assetId}.` };
      }
      const { assetId, revision, asset: { width, height } } = version;
      const { name, metadata: { grid } } = metadata.data;
      const { columns, rows } = gridSize(width, height, grid);
      if (tile.frame >= columns * rows) return { error: `«${name}» no contiene la tesela ${tile.frame}.` };
      let sha256 = hashes.get(assetId);
      if (!sha256) {
        const image = await source(assetId).catch(() => undefined);
        if (!image) return { error: `Falta la imagen del conjunto de teselas «${name}».` };
        try {
          if (image.length < 24 || image.readUInt32BE(16) !== width || image.readUInt32BE(20) !== height) throw new Error();
          PNG.sync.read(image);
        } catch {
          return { error: `La imagen del conjunto de teselas «${name}» está dañada.` };
        }
        sha256 = digest(image);
        hashes.set(assetId, sha256);
      }
      tilesets.push({ assetId, revision, name, width, height, metadata: { grid }, sha256 });
    }
  }
  return { tilesets };
}

export function createWorldMaps(database: PrismaClient) {
  let loaded: WorldStage | undefined;
  return async () => {
    const active = await database.activeWorldMap.findUnique({ where: { slot }, select: { releaseId: true } });
    if (!active) return undefined;
    if (loaded?.id === active.releaseId) return loaded;
    const release = await database.publishedWorldMap.findUniqueOrThrow({
      where: { id: active.releaseId }, select: { id: true, mapId: true, revision: true, manifest: true },
    });
    const { map } = worldMapManifest.parse(release.manifest);
    loaded = { id: release.id, mapId: release.mapId, revision: release.revision, geometry: mapGeometry(map) };
    return loaded;
  };
}

export function registerWorldMapStudio(
  app: FastifyInstance, database: PrismaClient, protectOrigin: Notice, read: Guard, publish: Guard,
) {
  app.get(studioPath, { onRequest: [protectOrigin, read] }, async () => {
    const active = await database.activeWorldMap.findUnique({ where: { slot }, select: { release: { select: summary } } });
    return { active: active?.release ?? null };
  });

  app.post<{ Params: { id: string } }>(`${studioPath}/:id`, { onRequest: [protectOrigin, publish] }, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const input = publishWorldMap.safeParse(request.body);
    if (!id.success || !input.success) return reply.code(400).send({ message: 'Indica un mapa y una revisión válidos.' });
    const { revision } = input.data;
    const record = await database.studioMap.findUnique({ where: { id: id.data } });
    const conflict = () => reply.code(409).send({ message: 'Cambió el borrador o el mapa activo. Reabre el mapa y vuelve a publicar.' });
    if (!record) return reply.code(404).send({ message: 'El borrador del mapa no existe.' });
    if (record.revision !== revision) return conflict();
    const parsed = mapDocument.safeParse(record.document);
    if (!parsed.success) {
      return reply.code(422).send({ message: `«${record.name}»: ${parsed.error.issues[0]?.message ?? 'revisa el mapa.'}` });
    }
    const map = parsed.data;
    if (!map.layers.collision.includes(false)) return reply.code(422).send({ message: 'El mapa necesita una celda transitable.' });
    const prepared = await prepareTilesets(database, map);
    if ('error' in prepared) return reply.code(422).send({ message: prepared.error });
    const manifest = { map, tilesets: prepared.tilesets };
    try {
      const result = await database.$transaction(async (transaction) => {
        if (!await transaction.studioMap.findUnique({ where: { id: record.id, revision }, select: { id: true } })) return null;
        const current = await transaction.activeWorldMap.findUnique({ where: { slot }, select: { release: { select: summary } } });
        if (current?.release.mapId === record.id && current.release.revision === revision) return current.release;
        const release = await transaction.publishedWorldMap.create({
          data: { mapId: record.id, revision, name: map.name, manifest, authorId: request.studioAccount!.id },
          select: summary,
        });
        await transaction.activeWorldMap.upsert({
          where: { slot }, create: { slot, releaseId: release.id }, update: { releaseId: release.id },
        });
        return release;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return result ?? conflict();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) return conflict();
      throw error;
    }
  });
}

export function registerWorldMapContent(app: FastifyInstance, database: PrismaClient) {
  async function manifest(value: string) {
    const id = characterId.safeParse(value);
    if (!id.success) return undefined;
    const result = await database.publishedWorldMap.findUnique({ where: { id: id.data }, select: { manifest: true } });
    return result ? worldMapManifest.parse(result.manifest) : undefined;
  }

  app.get<{ Params: { id: string } }>(`${worldPath}/:id`, async (request, reply) => {
    const content = await manifest(request.params.id);
    return content
      ? reply.header('Cache-Control', 'public, max-age=31536000, immutable').send(content)
      : reply.code(404).send({ message: 'La versión del mapa no existe.' });
  });

  app.get<{ Params: { id: string; assetId: string; revision: string } }>(`${worldPath}/:id/assets/:assetId/:revision`, async (request, reply) => {
    const { id, assetId } = request.params;
    const revision = studioRevisionParam.safeParse(request.params.revision);
    const asset = revision.success && (await manifest(id))?.tilesets.find((entry) =>
      entry.assetId === assetId && entry.revision === revision.data);
    if (!asset) return reply.code(404).send({ message: 'El recurso no pertenece a esta versión.' });
    const image = await source(asset.assetId).catch(() => undefined);
    if (!image || digest(image) !== asset.sha256) return reply.code(503).send({ message: `No se puede verificar «${asset.name}».` });
    return reply.type('image/png').header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=31536000, immutable').send(image);
  });
}
