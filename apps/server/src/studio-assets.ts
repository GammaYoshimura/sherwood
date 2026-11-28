import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { assetEdit, assetSearch, assetUpload, characterId, gridSize, studioRevisionParam, MAX_PNG_BYTES, MAX_PNG_EDGE } from '@sherwood/shared';
import type { AssetMetadata } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PNG } from 'pngjs';

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pageSize = 24;
const listing = { id: true, name: true, category: true, width: true, height: true, bytes: true, revision: true } as const;
const detail = { ...listing, metadata: true } as const;
export const studioAssetRoot = resolve(process.env.STUDIO_ASSET_DIR ?? 'studio-assets');

function defaultMetadata(width: number, height: number): AssetMetadata {
  return {
    grid: { width: Math.min(width, 32), height: Math.min(height, 32), margin: 0, spacing: 0 },
    anchor: { x: 0.5, y: 1 },
    animations: {},
    provenance: { author: '', license: '', source: '' },
  };
}

function thumbnail(source: PNG) {
  const scale = Math.min(1, 96 / Math.max(source.width, source.height));
  const image = new PNG({
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  });
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const offset = (Math.floor(y * source.height / image.height) * source.width +
        Math.floor(x * source.width / image.width)) * 4;
      source.data.copy(image.data, (y * image.width + x) * 4, offset, offset + 4);
    }
  }
  return PNG.sync.write(image);
}

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
type Notice = (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;

export function registerStudioAssets(
  app: FastifyInstance, database: PrismaClient, protectOrigin: Notice, read: Guard, draft: Guard,
) {
  const root = studioAssetRoot;
  const prefix = '/api/studio/assets';
  const reading = { onRequest: [protectOrigin, read] };
  const editing = { onRequest: [protectOrigin, draft] };
  app.addContentTypeParser('image/png', { parseAs: 'buffer', bodyLimit: MAX_PNG_BYTES },
    (_request, body, done) => done(null, body));

  app.get(prefix, reading, async (request, reply) => {
    const parsed = assetSearch.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: 'Revisa los filtros de recursos.' });
    const { q, category, page } = parsed.data;
    const assets = await database.studioAsset.findMany({
      where: { category, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
      select: listing,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    });
    return { assets: assets.slice(0, pageSize), hasMore: assets.length > pageSize };
  });

  app.post(`${prefix}/upload`, { ...editing, bodyLimit: MAX_PNG_BYTES }, async (request, reply) => {
    const parsed = assetUpload.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message: 'Indica un nombre y una categoría válidos.' });
    const body = request.body;
    if (!Buffer.isBuffer(body) || body.length < 24 || !body.subarray(0, 8).equals(signature) ||
      body.readUInt32BE(8) !== 13 || body.toString('ascii', 12, 16) !== 'IHDR') {
      return reply.code(415).send({ message: 'Selecciona un archivo PNG válido.' });
    }
    if (body.readUInt32BE(16) > MAX_PNG_EDGE || body.readUInt32BE(20) > MAX_PNG_EDGE) {
      return reply.code(422).send({ message: `El PNG puede medir hasta ${MAX_PNG_EDGE} píxeles por lado.` });
    }

    let image: PNG;
    try { image = PNG.sync.read(body); }
    catch { return reply.code(415).send({ message: 'El archivo no se puede leer como imagen PNG.' }); }
    const preview = thumbnail(image);
    const id = randomUUID();
    const directory = join(root, id);
    await mkdir(root, { recursive: true, mode: 0o750 });
    await mkdir(directory, { mode: 0o750 });
    try {
      await writeFile(join(directory, 'source.png'), body, { flag: 'wx', mode: 0o640 });
      await writeFile(join(directory, 'thumbnail.png'), preview, { flag: 'wx', mode: 0o640 });
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
    const metadata = defaultMetadata(image.width, image.height);
    const changes = { ...parsed.data, metadata };
    const asset = await database.studioAsset.create({
      data: {
        id, ...changes, width: image.width, height: image.height, bytes: body.length,
        revisions: { create: { revision: 1, authorId: request.studioAccount!.id, snapshot: changes } },
      },
      select: detail,
    });
    return reply.code(201).send(asset);
  });

  app.get<{ Params: { id: string } }>(`${prefix}/:id`, reading, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const asset = id.success ? await database.studioAsset.findUnique({ where: { id: id.data }, select: detail }) : null;
    return asset ?? reply.code(404).send({ message: 'El recurso no existe.' });
  });

  app.get<{ Params: { id: string; revision: string } }>(`${prefix}/:id/revisions/:revision`, reading, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const revision = studioRevisionParam.safeParse(request.params.revision);
    const version = id.success && revision.success
      ? await database.studioAssetRevision.findUnique({
        where: { assetId_revision: { assetId: id.data, revision: revision.data } }, include: { asset: { select: listing } },
      })
      : null;
    if (!version) return reply.code(404).send({ message: 'La revisión del recurso no existe.' });
    const snapshot = assetEdit.omit({ revision: true }).parse(version.snapshot);
    return { ...version.asset, ...snapshot, revision: version.revision };
  });

  app.get<{ Params: { id: string; kind: string } }>(`${prefix}/:id/image/:kind`, reading, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    const kind = request.params.kind;
    if (!id.success || (kind !== 'source' && kind !== 'thumbnail') ||
      !await database.studioAsset.findUnique({ where: { id: id.data }, select: { id: true } })) {
      return reply.code(404).send({ message: 'El recurso no existe.' });
    }
    const bytes = await readFile(join(root, id.data, `${kind}.png`));
    return reply.type('image/png').header('X-Content-Type-Options', 'nosniff').send(bytes);
  });

  app.put<{ Params: { id: string } }>(`${prefix}/:id`, { ...editing, bodyLimit: 48 * 1024 }, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    if (!id.success) return reply.code(404).send({ message: 'El recurso no existe.' });
    const parsed = assetEdit.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: 'Revisa los datos de la ficha y las animaciones.' });
    const { revision, ...changes } = parsed.data;
    const record = await database.studioAsset.findUnique({ where: { id: id.data }, select: { width: true, height: true } });
    if (!record) return reply.code(404).send({ message: 'El recurso no existe.' });
    const { columns, rows } = gridSize(record.width, record.height, changes.metadata.grid);
    if (!columns || !rows || columns * rows > 4096) {
      return reply.code(422).send({ message: 'La cuadrícula debe tener entre 1 y 4096 fotogramas completos.' });
    }
    if (Object.values(changes.metadata.animations).some((animation) =>
      animation?.frames.some((frame) => frame >= columns * rows))) {
      return reply.code(422).send({ message: 'Una animación tiene fotogramas fuera de la cuadrícula.' });
    }
    const asset = await database.$transaction(async (transaction) => {
      const updated = await transaction.studioAsset.updateMany({
        where: { id: id.data, revision }, data: { ...changes, revision: revision + 1 },
      });
      if (!updated.count) return null;
      await transaction.studioAssetRevision.create({
        data: { assetId: id.data, revision: revision + 1, authorId: request.studioAccount!.id, snapshot: changes },
      });
      return transaction.studioAsset.findUniqueOrThrow({ where: { id: id.data }, select: detail });
    });
    return asset ?? reply.code(409).send({ message: 'Otro editor guardó una revisión. Carga la versión actual para continuar.' });
  });
}
