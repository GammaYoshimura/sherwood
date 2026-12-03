import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import {
  assetEdit, characterId, extractMapChunk, gridSize, MAP_CHUNK_CELLS, MAX_MAP_CHUNKS_PER_AXIS, mapDocument, mapGeometry, publishWorldMap,
  classDocument, factionDocument, isWalkable, itemDocument, lootDocument, mapTiles, npcDocument, originCatalog, raceDocument, studioRevisionParam, tileKey, worldMapChunk, worldMapManifest, worldMapMetadata, WORLD,
} from '@sherwood/shared';
import type { CharacterAttributes, MapDocument, Tile, WorldCharacterSprite, WorldGeometry, WorldMapManifest, WorldTileset } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PNG } from 'pngjs';
import { studioAssetRoot } from './studio-assets.js';

const slot = 'start';
const worldPath = '/api/world/maps';
const studioPath = '/api/studio/world-map';
const summary = { id: true, mapId: true, revision: true, name: true, publishedAt: true } as const;
const snapshot = assetEdit.pick({ name: true, category: true, metadata: true });
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalize(entry)]));
  }
  return value;
}
const jsonDigest = (value: unknown) => {
  const serialized = JSON.stringify(canonicalize(value));
  if (serialized === undefined) throw new TypeError('El chunk no se puede serializar.');
  return digest(Buffer.from(serialized));
};
const source = (assetId: string) => readFile(join(studioAssetRoot, assetId, 'source.png'));
type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
type Notice = (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;

export interface WorldStage {
  id: string;
  mapId: string;
  revision: number;
  geometry: WorldGeometry;
  portals: MapDocument['portals'];
  npcSpawns: NonNullable<MapDocument['npcSpawns']>;
  npcs: WorldMapManifest['npcs'];
  name: string;
}

export interface WorldRelease {
  entry: WorldStage;
  stages: ReadonlyMap<string, WorldStage>;
  classes: ReadonlyMap<string, { resource?: 'mana' | 'energy' | 'rage'; health?: number; power?: number; attributes?: CharacterAttributes }>;
}

async function prepareTilesets(database: PrismaClient, map: MapDocument, hashes: Map<string, string>):
Promise<{ tilesets: WorldTileset[] } | { error: string }> {
  const references = new Map<string, Tile>();
  for (const tile of mapTiles(map)) {
    const key = tileKey(tile);
    if ((references.get(key)?.frame ?? -1) < tile.frame) references.set(key, tile);
  }
  const needed = [...references.values()];
  const tilesets: WorldTileset[] = [];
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

const draftSelect = { id: true, revision: true, name: true, document: true } as const;
type WorldDraft = Prisma.StudioMapGetPayload<{ select: typeof draftSelect }>;
const stageSelect = { id: true, mapId: true, revision: true, manifest: true } as const;

async function prepareWorld(database: PrismaClient, entry: WorldDraft) {
  const maps = new Map<string, { revision: number; manifest: WorldMapManifest }>();
  const encounterRevisions = new Map<string, number>();
  const itemRevisions = new Map<string, number>();
  const pending = [entry];
  const scheduled = new Set([entry.id]);
  const hashes = new Map<string, string>();
  for (let index = 0; index < pending.length; index += 1) {
    const draft = pending[index]!;
    const parsed = mapDocument.safeParse(draft.document);
    const fail = (message: string) => ({ error: `«${draft.name}» · ${message}` });
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Revisa el borrador del mapa.');
    const map = parsed.data;
    if (!map.layers.collision.includes(false)) return fail('El mapa necesita una celda transitable.');

    const positions = new Set<number>();
    for (const portal of map.portals) {
      const i = portal.y * map.width + portal.x;
      if (map.layers.collision[i]) return fail(`El portal en (${portal.x}, ${portal.y}) está sobre una colisión.`);
      if (positions.has(i)) return fail(`Hay varios portales en (${portal.x}, ${portal.y}).`);
      positions.add(i);
      if (scheduled.has(portal.targetMapId)) continue;
      const destination = await database.studioMap.findUnique({ where: { id: portal.targetMapId }, select: draftSelect });
      if (!destination) return fail(`El portal en (${portal.x}, ${portal.y}) apunta a un mapa que falta.`);
      scheduled.add(destination.id);
      pending.push(destination);
    }

    const prepared = await prepareTilesets(database, map, hashes);
    if ('error' in prepared) return fail(prepared.error);
    const npcIds = [...new Set((map.npcSpawns ?? []).map(({ npcId }) => npcId))];
    const records = npcIds.length ? await database.studioEncounter.findMany({
      where: { kind: 'npc', id: { in: npcIds } }, select: { id: true, name: true, revision: true, document: true },
    }) : [];
    for (const record of records) {
      if (encounterRevisions.has(record.id) && encounterRevisions.get(record.id) !== record.revision) return fail('Un NPC cambió durante la publicación; inténtalo de nuevo.');
      encounterRevisions.set(record.id, record.revision);
    }
    const npcDrafts = records.flatMap((record) => {
      const npc = npcDocument.safeParse(record.document);
      return npc.success && !npc.data.retired ? [{ id: record.id, name: record.name, document: npc.data }] : [];
    });
    const lootIds = [...new Set(npcDrafts.flatMap(({ document }) => document.lootId ? [document.lootId] : []))];
    const lootRecords = lootIds.length ? await database.studioEncounter.findMany({
      where: { kind: 'loot', id: { in: lootIds } }, select: { id: true, revision: true, document: true },
    }) : [];
    const lootTables = new Map(lootRecords.flatMap((record) => {
      const parsed = lootDocument.safeParse(record.document);
      return parsed.success ? [[record.id, { id: record.id, revision: record.revision, table: parsed.data }] as const] : [];
    }));
    for (const record of lootRecords) {
      if (encounterRevisions.has(record.id) && encounterRevisions.get(record.id) !== record.revision) return fail('Una tabla de botín cambió durante la publicación; inténtalo de nuevo.');
      encounterRevisions.set(record.id, record.revision);
    }
    const itemIds = [...new Set([...lootTables.values()].flatMap(({ table }) => table.entries.map(({ itemId }) => itemId)))];
    const itemRecords = itemIds.length ? await database.studioItem.findMany({
      where: { id: { in: itemIds } }, select: { id: true, revision: true, document: true },
    }) : [];
    const items = new Map(itemRecords.flatMap((record) => {
      const parsed = itemDocument.safeParse(record.document);
      return parsed.success ? [[record.id, { id: record.id, revision: record.revision, document: parsed.data }] as const] : [];
    }));
    for (const record of itemRecords) {
      if (itemRevisions.has(record.id) && itemRevisions.get(record.id) !== record.revision) return fail('Un objeto cambió durante la publicación; inténtalo de nuevo.');
      itemRevisions.set(record.id, record.revision);
    }
    for (const { name, document } of npcDrafts) {
      if (!document.lootId) continue;
      const table = lootTables.get(document.lootId);
      if (!table) return fail(`La tabla de botín de «${name}» no existe o no es válida.`);
      if (table.table.entries.some(({ itemId }) => !items.has(itemId))) return fail(`La tabla de botín de «${name}» contiene un objeto inexistente o inválido.`);
    }
    const spriteReferences = new Map<string, NonNullable<(typeof npcDrafts)[number]['document']['sprite']>>();
    for (const { document: npc } of npcDrafts) if (npc.sprite) spriteReferences.set(tileKey(npc.sprite), npc.sprite);
    const spriteRevisions = [...spriteReferences.values()];
    const worldSprites = new Map<string, WorldCharacterSprite>();
    for (let offset = 0; offset < spriteRevisions.length; offset += 128) {
      const batch = spriteRevisions.slice(offset, offset + 128);
      const versions = await database.studioAssetRevision.findMany({
        where: { OR: batch.map(({ assetId, revision }) => ({ assetId, revision })) },
        select: { assetId: true, revision: true, snapshot: true, asset: { select: { width: true, height: true } } },
      });
      const versionByKey = new Map(versions.map((version) => [tileKey(version), version]));
      for (const reference of batch) {
        const version = versionByKey.get(tileKey(reference));
        const metadata = snapshot.safeParse(version?.snapshot);
        if (!version || !metadata.success || metadata.data.category !== 'character') {
          return fail(`Falta la revisión de personaje ${reference.revision} del NPC.`);
        }
        const { width, height } = version.asset;
        const { grid, anchor, animations } = metadata.data.metadata;
        const { columns, rows } = gridSize(width, height, grid);
        const idleFrame = animations.idle?.frames[0] ?? 0;
        if (!columns || !rows || idleFrame >= columns * rows) return fail(`El sprite de «${metadata.data.name}» no tiene un fotograma de reposo válido.`);
        let sha256 = hashes.get(reference.assetId);
        if (!sha256) {
          const image = await source(reference.assetId).catch(() => undefined);
          if (!image) return fail(`Falta el sprite «${metadata.data.name}».`);
          try {
            if (image.length < 24 || image.readUInt32BE(16) !== width || image.readUInt32BE(20) !== height) throw new Error();
            PNG.sync.read(image);
          } catch { return fail(`El sprite «${metadata.data.name}» está dañado.`); }
          sha256 = digest(image);
          hashes.set(reference.assetId, sha256);
        }
        worldSprites.set(tileKey(reference), {
          ...reference, name: metadata.data.name, width, height, metadata: { grid, anchor, animations }, sha256,
        });
      }
    }
    const npcs = npcDrafts.map(({ id, name, document: npc }) => ({
      id, name, title: npc.title, faction: npc.faction, greeting: npc.greeting,
      level: npc.level, health: npc.health, attack: npc.attack, armor: npc.armor,
      attackRange: npc.attackRange, chaseSeconds: npc.chaseSeconds, returnSpeed: npc.returnSpeed, behavior: npc.behavior,
      loot: npc.lootId ? { ...lootTables.get(npc.lootId)!,
        items: [...new Set(lootTables.get(npc.lootId)!.table.entries.map(({ itemId }) => itemId))].map((id) => items.get(id)!) } : null,
      sprite: npc.sprite ? worldSprites.get(tileKey(npc.sprite)) ?? null : null,
    }));
    maps.set(draft.id, { revision: draft.revision, manifest: { map, tilesets: prepared.tilesets, npcs } });
  }
  for (const { manifest: { map } } of maps.values()) {
    for (const { x, y, targetMapId, targetX, targetY } of map.portals) {
      const target = maps.get(targetMapId)!.manifest.map;
      if (targetX >= target.width || targetY >= target.height || target.layers.collision[targetY * target.width + targetX]) {
        return { error: `«${map.name}» · El portal en (${x}, ${y}) necesita una llegada transitable en «${target.name}» (${targetX}, ${targetY}).` };
      }
    }
  }
  return { maps, encounterRevisions, itemRevisions };
}

function loadStage(row: Prisma.PublishedWorldMapGetPayload<{ select: typeof stageSelect }>): WorldStage {
  const { map, npcs } = worldMapManifest.parse(row.manifest);
  return { id: row.id, mapId: row.mapId, revision: row.revision, name: map.name, geometry: mapGeometry(map), portals: map.portals, npcSpawns: map.npcSpawns ?? [], npcs };
}

export function createWorldMaps(database: PrismaClient) {
  let loaded: WorldRelease | undefined;
  return async () => {
    const active = await database.activeWorldMap.findUnique({ where: { slot }, select: { releaseId: true } });
    if (!active) return undefined;
    if (loaded?.entry.id === active.releaseId) return loaded;
    const release = await database.publishedWorldMap.findUniqueOrThrow({
      where: { id: active.releaseId }, select: { ...stageSelect, origins: true, stages: { select: stageSelect } },
    });
    const entry = loadStage(release);
    const stages = new Map([[entry.mapId, entry]]);
    for (const row of release.stages) stages.set(row.mapId, loadStage(row));
    const classes = new Map(originCatalog.parse(release.origins ?? []).flatMap((faction) =>
      faction.races.flatMap((race) => race.classes.map((item) => [item.id, item] as const))));
    loaded = { entry, stages, classes };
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
    const record = await database.studioMap.findUnique({ where: { id: id.data }, select: draftSelect });
    const conflict = () => reply.code(409).send({ message: 'Cambió el borrador o el mapa activo. Reabre el mapa y vuelve a publicar.' });
    if (!record) return reply.code(404).send({ message: 'El borrador del mapa no existe.' });
    if (record.revision !== revision) return conflict();
    const prepared = await prepareWorld(database, record);
    if ('error' in prepared) return reply.code(422).send({ message: prepared.error });
    const maps = prepared.maps;
    const authorId = request.studioAccount!.id;
    const editions = [...maps].map(([mapId, { revision, manifest }]) => {
      const id = randomUUID();
      const chunks = [];
      for (let chunkY = 0; chunkY < Math.ceil(manifest.map.height / MAP_CHUNK_CELLS); chunkY += 1) {
        for (let chunkX = 0; chunkX < Math.ceil(manifest.map.width / MAP_CHUNK_CELLS); chunkX += 1) {
          const document = extractMapChunk(mapId, revision, manifest.map, chunkX, chunkY);
          const serialized = JSON.stringify(document);
          chunks.push({
            publishedMapId: id, chunkX, chunkY, sha256: jsonDigest(document),
            document: JSON.parse(serialized) as Prisma.InputJsonValue,
          });
        }
      }
      return { id, mapId, revision, manifest, name: manifest.map.name, authorId, chunks };
    });
    const [entry, ...destinations] = editions;
    try {
      const result = await database.$transaction(async (transaction) => {
        for (const [revisions, kind] of [[prepared.encounterRevisions, 'encounter'], [prepared.itemRevisions, 'item']] as const) {
          const ids = [...revisions.keys()];
          for (let i = 0; i < ids.length; i += 128) {
            const batch = ids.slice(i, i + 128);
            const current = kind === 'encounter'
              ? await transaction.studioEncounter.findMany({ where: { id: { in: batch } }, select: { id: true, revision: true } })
              : await transaction.studioItem.findMany({ where: { id: { in: batch } }, select: { id: true, revision: true } });
            if (current.length !== batch.length || current.some((row) => revisions.get(row.id) !== row.revision)) return null;
          }
        }
        for (let i = 0; i < editions.length; i += 128) {
          const batch = editions.slice(i, i + 128);
          const latest = await transaction.studioMap.findMany({
            where: { id: { in: batch.map(({ mapId }) => mapId) } }, select: { id: true, revision: true },
          });
          if (latest.length !== batch.length || latest.some(({ id, revision }) => maps.get(id)?.revision !== revision)) return null;
        }
        const entries = await transaction.studioEncounter.findMany({
          where: { kind: { in: ['faction', 'race', 'class'] } }, select: { id: true, kind: true, document: true },
          orderBy: { id: 'asc' },
        });
        const classes = new Map(entries.filter((item) => item.kind === 'class').flatMap((item) => {
          const parsed = classDocument.safeParse(item.document);
          return parsed.success ? [[item.id, { id: item.id, name: parsed.data.name, resource: parsed.data.resource,
            health: parsed.data.initial.health + 10 * parsed.data.initial.stamina, power: parsed.data.initial.power,
            attributes: { stamina: parsed.data.initial.stamina, strength: parsed.data.initial.strength,
              agility: parsed.data.initial.agility, intellect: parsed.data.initial.intellect } }] as const] : [];
        }));
        const factions = entries.filter((item) => item.kind === 'faction').flatMap((item) => {
          const parsed = factionDocument.safeParse(item.document);
          return parsed.success && parsed.data.available
            ? [{ id: item.id, name: parsed.data.name, description: parsed.data.description, races: [] as {
              id: string; name: string; description: string; start: { mapId: string; x: number; y: number };
              classes: { id: string; name: string; resource: 'mana' | 'energy' | 'rage'; health: number; power: number;
                attributes: { stamina: number; strength: number; agility: number; intellect: number } }[];
            }[] }] : [];
        });
        for (const item of entries.filter((entry) => entry.kind === 'race')) {
          const parsed = raceDocument.safeParse(item.document);
          if (!parsed.success || !parsed.data.available || !parsed.data.factionId || !parsed.data.start) continue;
          const race = parsed.data;
          const faction = factions.find((value) => value.id === race.factionId);
          const start = race.start!;
          const map = maps.get(start.mapId)?.manifest.map;
          const allowed = race.classIds.flatMap((classId) => classes.has(classId) ? [classes.get(classId)!] : []);
          if (!faction || !map || !allowed.length || allowed.length !== race.classIds.length ||
            !isWalkable({ x: (start.x + 0.5) * WORLD.cell, y: (start.y + 0.5) * WORLD.cell }, mapGeometry(map))) continue;
          faction.races.push({ id: item.id, name: race.name, description: race.description, start, classes: allowed });
        }
        const origins = factions.filter((faction) => faction.races.length);
        const current = await transaction.activeWorldMap.findUnique({
          where: { slot }, select: { release: { select: {
            ...summary, origins: true, manifest: true, chunks: { select: { chunkX: true, chunkY: true } },
            stages: { select: { mapId: true, revision: true, manifest: true, chunks: { select: { chunkX: true, chunkY: true } } } },
          } } },
        });
        if (current?.release.mapId === record.id && current.release.revision === revision) {
          const { stages, chunks, manifest: currentManifest, origins: currentOrigins, ...same } = current.release;
          const expectedChunkCount = (mapId: string) => {
            const map = maps.get(mapId)!.manifest.map;
            return Math.ceil(map.width / MAP_CHUNK_CELLS) * Math.ceil(map.height / MAP_CHUNK_CELLS);
          };
          if (jsonDigest(originCatalog.parse(currentOrigins ?? [])) === jsonDigest(origins) &&
            jsonDigest(worldMapManifest.parse(currentManifest)) === jsonDigest(maps.get(record.id)!.manifest) &&
            chunks.length === expectedChunkCount(record.id) && stages.length === destinations.length &&
            stages.every(({ mapId, revision, manifest: stageManifest, chunks: stageChunks }) =>
              maps.get(mapId)?.revision === revision && stageChunks.length === expectedChunkCount(mapId) &&
              jsonDigest(worldMapManifest.parse(stageManifest)) === jsonDigest(maps.get(mapId)!.manifest))) return same;
        }
        const release = await transaction.publishedWorldMap.create({ data: {
          id: entry!.id, mapId: entry!.mapId, revision: entry!.revision, manifest: entry!.manifest,
          name: entry!.name, authorId: entry!.authorId, origins,
        }, select: summary });
        for (let i = 0; i < destinations.length; i += 64) {
          await transaction.publishedWorldMap.createMany({
            data: destinations.slice(i, i + 64).map((destination) => ({
              id: destination.id, mapId: destination.mapId, revision: destination.revision, manifest: destination.manifest,
              name: destination.name, authorId: destination.authorId, worldId: release.id,
            })),
          });
        }
        for (const edition of editions) {
          for (let i = 0; i < edition.chunks.length; i += 128) {
            await transaction.publishedWorldMapChunk.createMany({ data: edition.chunks.slice(i, i + 128) });
          }
        }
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

  app.get<{ Params: { id: string } }>(`${worldPath}/:id/metadata`, async (request, reply) => {
    const id = characterId.safeParse(request.params.id);
    if (!id.success) return reply.code(404).send({ message: 'La versión del mapa no existe.' });
    const row = await database.publishedWorldMap.findUnique({
      where: { id: id.data }, select: { mapId: true, revision: true, manifest: true, _count: { select: { chunks: true } } },
    });
    if (!row) return reply.code(404).send({ message: 'La versión del mapa no existe.' });
    const content = worldMapManifest.parse(row.manifest);
    const { name, width, height, tileSize } = content.map;
    const expected = Math.ceil(width / MAP_CHUNK_CELLS) * Math.ceil(height / MAP_CHUNK_CELLS);
    const metadata = worldMapMetadata.parse({
      mapId: row.mapId, revision: row.revision, name, width, height, tileSize,
      chunkSize: MAP_CHUNK_CELLS, chunksAvailable: row._count.chunks === expected,
      tilesets: content.tilesets, npcs: content.npcs,
    });
    return reply.header('Cache-Control', 'public, max-age=31536000, immutable').send(metadata);
  });

  app.get<{ Params: { id: string; chunkX: string; chunkY: string } }>(`${worldPath}/:id/chunks/:chunkX/:chunkY`, async (request, reply) => {
    const { id: value, chunkX: x, chunkY: y } = request.params;
    const id = characterId.safeParse(value);
    const chunkX = Number(x), chunkY = Number(y);
    if (!id.success || !Number.isInteger(chunkX) || !Number.isInteger(chunkY) || chunkX < 0 || chunkY < 0 ||
        chunkX >= MAX_MAP_CHUNKS_PER_AXIS || chunkY >= MAX_MAP_CHUNKS_PER_AXIS) {
      return reply.code(400).send({ message: 'Indica coordenadas de chunk válidas.' });
    }
    const stored = await database.publishedWorldMapChunk.findUnique({
      where: { publishedMapId_chunkX_chunkY: { publishedMapId: id.data, chunkX, chunkY } },
      select: { document: true, sha256: true },
    });
    if (!stored) return reply.code(404).send({ message: 'El chunk no existe en esta versión del mapa.' });
    if (jsonDigest(stored.document) !== stored.sha256) return reply.code(500).send({ message: 'La huella del chunk publicado no coincide.' });
    const parsed = worldMapChunk.safeParse({ document: stored.document, sha256: stored.sha256 });
    if (!parsed.success) return reply.code(500).send({ message: 'El chunk publicado está dañado.' });
    return reply.header('Cache-Control', 'public, max-age=31536000, immutable').send(parsed.data);
  });

  app.get<{ Params: { id: string; assetId: string; revision: string } }>(`${worldPath}/:id/assets/:assetId/:revision`, async (request, reply) => {
    const { id, assetId } = request.params;
    const revision = studioRevisionParam.safeParse(request.params.revision);
    const content = revision.success ? await manifest(id) : undefined;
    const asset = content && revision.success
      ? [...content.tilesets, ...content.npcs.flatMap(({ sprite }) => sprite ? [sprite] : [])].find((entry) =>
        entry.assetId === assetId && entry.revision === revision.data)
      : undefined;
    if (!asset) return reply.code(404).send({ message: 'El recurso no pertenece a esta versión.' });
    const image = await source(asset.assetId).catch(() => undefined);
    if (!image || digest(image) !== asset.sha256) return reply.code(503).send({ message: `No se puede verificar «${asset.name}».` });
    return reply.type('image/png').header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=31536000, immutable').send(image);
  });
}
