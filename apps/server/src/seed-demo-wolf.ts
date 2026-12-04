import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { PNG } from 'pngjs';
import { assetMetadata, itemDocument, lootDocument, mapDocument, npcDocument, WORLD } from '@sherwood/shared';

// Development content: stable IDs keep repeated executions from overwriting Studio edits.
const assetId = 'b832df8c-f5d4-4d12-8f66-3451f3708a01';
const itemId = 'b832df8c-f5d4-4d12-8f66-3451f3708a02';
const lootId = 'b832df8c-f5d4-4d12-8f66-3451f3708a03';
const npcId = 'b832df8c-f5d4-4d12-8f66-3451f3708a04';
const db = new PrismaClient();
const json = (value: unknown) => value as Prisma.InputJsonValue;

async function main() {
  const admin = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } });
  const active = await db.activeWorldMap.findUniqueOrThrow({ where: { slot: 'start' }, include: { release: { include: { stages: true } } } });
  const releases = [active.release, ...active.release.stages];
  const drafts = await db.studioMap.findMany({ where: { id: { in: releases.map((r) => r.mapId) } } });
  if (releases.some((r) => drafts.find((d) => d.id === r.mapId)?.revision !== r.revision)) {
    throw new Error('Hay borradores de mapas sin publicar. No se modificarán ni publicarán automáticamente.');
  }
  const record = drafts.find((d) => d.id === active.release.mapId)!;
  const map = mapDocument.parse(record.document);
  const image = await readFile('/app/assets/examples/studio-lobo.png');
  const png = PNG.sync.read(image);
  const metadata = assetMetadata.parse({ grid: { width: png.width, height: png.height, margin: 0, spacing: 0 }, anchor: { x: 0.5, y: 0.84 }, animations: {}, provenance: { author: 'Sherwood', license: 'Original', source: 'Recurso de desarrollo' } });
  const directory = join(process.env.STUDIO_ASSET_DIR ?? 'studio-assets', assetId);
  await mkdir(directory, { recursive: true });
  const thumb = new PNG({ width: 96, height: Math.round(96 * png.height / png.width) });
  for (let y = 0; y < thumb.height; y++) for (let x = 0; x < thumb.width; x++) {
    const source = (Math.floor(y * png.height / thumb.height) * png.width + Math.floor(x * png.width / thumb.width)) * 4;
    png.data.copy(thumb.data, (y * thumb.width + x) * 4, source, source + 4);
  }
  for (const [file, contents] of [['source.png', image], ['thumbnail.png', PNG.sync.write(thumb)]] as const) {
    try { await writeFile(join(directory, file), contents, { flag: 'wx' }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  const asset = { name: 'Lobo del sendero', category: 'character', metadata };
  const item = itemDocument.parse({ name: 'Piel de lobo', description: 'Una piel obtenida de un lobo del sendero.', rarity: 'common', icon: null, maxStack: 20, trade: 'tradeable', buyPrice: null, sellPrice: 5, kind: 'material' });
  const loot = lootDocument.parse({ name: 'Botín de lobo', entries: [{ itemId, chance: 10000, min: 1, max: 1, group: null }] });
  const npc = npcDocument.parse({ name: 'Lobo del sendero', title: 'Bestia', greeting: '', sprite: { assetId, revision: 1 }, faction: 'hostile', level: 1, health: 35, mana: 0, attack: 4, armor: 0, attackRange: 1, chaseSeconds: 15, returnSpeed: 3, behavior: { kind: 'aggressive', speed: 2, perception: 3, leash: 7 }, lootId, retired: false });
  await db.$transaction(async (tx) => {
    await tx.studioAsset.upsert({ where: { id: assetId }, update: {}, create: { id: assetId, ...asset, metadata: json(metadata), width: png.width, height: png.height, bytes: image.length, revisions: { create: { revision: 1, authorId: admin.id, snapshot: json(asset) } } } });
    await tx.studioItem.upsert({ where: { id: itemId }, update: {}, create: { id: itemId, name: item.name, kind: item.kind, rarity: item.rarity, document: json(item), revisions: { create: { revision: 1, authorId: admin.id, document: json(item) } } } });
    for (const entry of [{ id: lootId, kind: 'loot', document: loot }, { id: npcId, kind: 'npc', document: npc }]) {
      await tx.studioEncounter.upsert({ where: { id: entry.id }, update: {}, create: { id: entry.id, kind: entry.kind, name: entry.document.name, document: json(entry.document), revisions: { create: { revision: 1, authorId: admin.id, document: json(entry.document) } } } });
    }
    if (!(map.npcSpawns ?? []).some((s) => s.npcId === npcId)) {
      const character = await tx.character.findFirst({ where: { positionMapId: record.id }, orderBy: { createdAt: 'asc' } });
      const center = character ? { x: Math.floor(character.positionX / WORLD.cell), y: Math.floor(character.positionY / WORLD.cell) } : map.spawns[0] ?? { x: 0, y: 0 };
      const candidates = [];
      for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
        const distance = Math.hypot(x - center.x, y - center.y);
        if (distance >= 5 && distance <= 9 && !map.layers.collision[y * map.width + x] && !(map.npcSpawns ?? []).some((s) => s.x === x && s.y === y) && !map.portals.some((p) => p.x === x && p.y === y)) candidates.push({ x, y, distance });
      }
      candidates.sort ( (a, b) => a.distance - b.distance );
      const point = candidates[0];
      if (!point) throw new Error('No hay una casilla libre cerca del punto de inicio.');
      map.npcSpawns = [...(map.npcSpawns ?? []), { x: point.x, y: point.y, npcId, respawnSeconds: 25, maxAlive: 1, patrol: [] }];
      mapDocument.parse(map);
      const updated = await tx.studioMap.updateMany({ where: { id: record.id, revision: record.revision }, data: { revision: { increment: 1 }, document: json(map) } });
      if (updated.count !== 1) throw new Error('El mapa ha cambiado mientras se preparaba el lobo.');
      await tx.studioMapRevision.create({ data: { mapId: record.id, revision: record.revision + 1, authorId: admin.id, document: json(map) } });
      record.revision++;
      console.log(`Lobo situado en ${map.name}: ${point.x}, ${point.y}.`);
    }
  });
  const password = process.env.DEMO_STUDIO_PASSWORD;
  if (!password) throw new Error('Indica DEMO_STUDIO_PASSWORD para publicar el mapa de desarrollo.');
  const headers = { 'content-type': 'application/json', origin: 'http://127.0.0.1:2567' };
  const login = await fetch('http://127.0.0.1:2567/api/studio/auth/login', { method: 'POST', headers, body: JSON.stringify({ email: admin.email, password }) });
  if (!login.ok) throw new Error(`No se pudo iniciar sesión en Studio: ${login.status}`);
  const cookie = login.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  const publish = await fetch(`http://127.0.0.1:2567/api/studio/world-map/${record.id}`, { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ revision: record.revision }) });
  if (!publish.ok) throw new Error(`No se pudo publicar el mapa: ${publish.status} ${await publish.text()}`);
  console.log('Mapa publicado con el lobo.');
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
