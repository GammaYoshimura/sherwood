import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { emptyMap } from '@sherwood/shared';
import { PNG } from 'pngjs';
import { browser } from './http-browser.mjs';

const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studio = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';
const mapsPath = '/api/studio/maps';
const assetsPath = '/api/studio/assets';

test('borradores privados, destinos, teselas fijadas y JSON por revisión', { timeout: 20_000 }, async (t) => {
  const database = new PrismaClient();
  const tag = randomBytes(6).toString('hex');
  const email = `map-editor-${tag}@example.invalid`;
  const password = randomBytes(20).toString('hex');
  const uploaded = [];
  const maps = [];
  t.after(async () => {
    try {
      await database.studioMap.deleteMany({ where: { id: { in: maps } } });
      await database.studioAsset.deleteMany({ where: { id: { in: uploaded } } });
      for (const id of uploaded) await rm(join(process.env.STUDIO_ASSET_DIR, id), { recursive: true, force: true });
      await database.user.deleteMany({ where: { email } });
    } finally { await database.$disconnect(); }
  });

  const publicApi = browser(game);
  const anonymous = browser(studio);
  const staff = browser(studio);
  assert.equal((await publicApi.fetchApi(mapsPath)).status, 404);
  assert.equal((await anonymous.fetchApi(mapsPath)).status, 401);
  assert.equal((await anonymous.fetchApi(mapsPath, 'POST', { name: 'anónimo' })).status, 401);
  const registered = await publicApi.fetchApi('/api/auth/register', 'POST', { email, password });
  assert.equal(registered.status, 201);
  const { id: authorId } = await registered.json();
  await database.user.update({ where: { id: authorId }, data: { role: 'GM' } });
  assert.equal((await staff.fetchApi('/api/studio/auth/login', 'POST', { email, password })).status, 200);

  const setup = { name: `Mapa ${tag}`, width: 6, height: 4, tileSize: 32 };
  async function create(settings) {
    const response = await staff.fetchApi(mapsPath, 'POST', settings);
    assert.equal(response.status, 201, await response.clone().text());
    const record = await response.json();
    maps.push(record.id);
    return record;
  }
  const first = await create(setup);
  const destination = await create({ ...setup, name: `Destino ${tag}`, width: 2, height: 2, tileSize: 16 });
  const path = `${mapsPath}/${first.id}`;
  assert.deepEqual(await (await staff.fetchApi(path)).json(), first);
  assert.equal(first.revision, 1);
  const listed = (await (await staff.fetchApi(mapsPath)).json()).maps.find(({ id }) => id === first.id);
  assert.deepEqual(listed, { ...setup, id: first.id, revision: 1 });
  assert.equal((await staff.fetchApi(mapsPath, 'POST', { ...setup, width: 65 })).status, 400);

  const raw = PNG.sync.write(new PNG({ width: 64, height: 32 }));
  const upload = await staff.fetchApi(`${assetsPath}/upload?name=${tag}&category=tileset`, 'POST', raw);
  assert.equal(upload.status, 201);
  const asset = await upload.json();
  uploaded.push(asset.id);
  const update = await staff.fetchApi(`${assetsPath}/${asset.id}`, 'PUT', {
    name: asset.name, category: asset.category, revision: 1,
    metadata: { ...asset.metadata, grid: { ...asset.metadata.grid, width: 64 } },
  });
  assert.equal(update.status, 200);
  const revisionUrl = `${assetsPath}/${asset.id}/revisions/1`;
  assert.equal((await anonymous.fetchApi(revisionUrl)).status, 401);
  assert.deepEqual(await (await staff.fetchApi(revisionUrl)).json(), asset);

  const edited = structuredClone(first.map);
  edited.layers.ground.fill({ assetId: asset.id, revision: 1, frame: 1 }, 0, 3);
  edited.layers.detail[1] = { assetId: asset.id, revision: 2, frame: 0 };
  edited.layers.upper[1] = { assetId: asset.id, revision: 1, frame: 0 };
  edited.layers.collision[1] = true;
  edited.spawns = [{ x: 2, y: 0 }];
  edited.zones = [
    { x: 0, y: 0, width: 3, height: 2, kind: 'sanctuary', priority: 2 },
    { x: 2, y: 0, width: 3, height: 2, kind: 'pvp', priority: 6 },
    { x: 5, y: 3, width: 1, height: 1, kind: 'transition', priority: 1 },
  ];
  edited.portals = [{ x: 4, y: 3, targetMapId: destination.id, targetX: 1, targetY: 1, facing: 'west' }];
  edited.walls = [{ x: 5, y: 4, axis: 'x', height: 2, tile: { assetId: asset.id, revision: 1, frame: 1 } }];
  const save = (map, revision = 1) => staff.fetchApi(path, 'PUT', { revision, map });
  const blocked = await save({ ...edited, spawns: [{ x: 1, y: 0 }] });
  assert.equal(blocked.status, 422);
  assert.match((await blocked.json()).message, /\(1, 0\)/);
  const invalidPortal = await save({ ...edited, portals: [{ ...edited.portals[0], targetX: 2 }] });
  assert.equal(invalidPortal.status, 422);
  assert.match((await invalidPortal.json()).message, /portal en \(4, 3\)/);
  const invalidTexture = structuredClone(edited);
  invalidTexture.layers.ground[0].revision = 2;
  assert.equal((await save(invalidTexture)).status, 422);
  assert.equal((await save({ ...edited, walls: [{ ...edited.walls[0], tile: { assetId: asset.id, revision: 2, frame: 1 } }] })).status, 422);
  assert.equal((await save({ ...edited, walls: [...edited.walls, edited.walls[0]] })).status, 422);
  assert.equal((await save({ ...edited, walls: [{ ...edited.walls[0], axis: 'y' }] })).status, 422);
  assert.equal((await staff.fetchApi(path, 'PUT', { revision: 1, map: { ...edited, width: 8 } })).status, 422);

  const [firstWrite, secondWrite] = await Promise.all([save(edited), save(edited)]);
  assert.deepEqual([firstWrite.status, secondWrite.status].sort(), [200, 409], await firstWrite.clone().text());
  const expected = { id: first.id, revision: 2, map: edited };
  assert.deepEqual(await (await staff.fetchApi(path)).json(), expected);
  const exportPath = (revision) => `/api/studio/map-revisions/${revision}/maps/${first.id}.json`;
  assert.equal((await anonymous.fetchApi(exportPath(2))).status, 401);
  assert.equal((await publicApi.fetchApi(exportPath(2))).status, 404);
  assert.equal((await staff.fetchApi(exportPath(3))).status, 404);
  const exportResponse = await staff.fetchApi(exportPath(2));
  assert.equal(exportResponse.headers.get('content-disposition'), `attachment; filename="${first.id}.json"`);
  assert.deepEqual(await exportResponse.json(), edited);
  assert.deepEqual(await (await staff.fetchApi(exportPath(1))).json(), first.map);
  const revisions = await database.studioMapRevision.findMany({ where: { mapId: first.id }, orderBy: { revision: 'asc' } });
  assert.deepEqual(revisions.map(({ revision, authorId: editor }) => [revision, editor]), [[1, authorId], [2, authorId]]);

  const destinationPath = `${mapsPath}/${destination.id}`;
  const write = (record, map) => staff.fetchApi(`${mapsPath}/${record.id}`, 'PUT', { revision: record.revision, map });
  const expanded = emptyMap({ ...destination.map, width: 4, height: 3 });
  const expansion = await write(destination, expanded);
  assert.equal(expansion.status, 200, await expansion.clone().text());
  const expandedRecord = await expansion.json();
  assert.equal(expandedRecord.id, destination.id);
  assert.equal(expandedRecord.revision, 2);
  assert.deepEqual((await (await staff.fetchApi(destinationPath)).json()).map, expanded);
  const newSummary = (await (await staff.fetchApi(mapsPath)).json()).maps.find(({ id }) => id === destination.id);
  assert.deepEqual([newSummary.width, newSummary.height], [4, 3]);
  const legacyDestination = await staff.fetchApi(`/api/studio/map-revisions/1/maps/${destination.id}.json`);
  assert.deepEqual(await legacyDestination.json(), destination.map);

  const cropped = await write(expandedRecord, destination.map);
  assert.equal(cropped.status, 200);
  const croppedRecord = await cropped.json();
  const tooSmall = await write(croppedRecord, emptyMap({ ...destination.map, width: 1, height: 1 }));
  assert.equal(tooSmall.status, 422);
  assert.match((await tooSmall.json()).message, /Un portal de .* apunta a \(1, 1\)/);
  assert.deepEqual(await (await staff.fetchApi(destinationPath)).json(), croppedRecord);
  assert.equal((await write(croppedRecord, { ...destination.map, tileSize: 64 })).status, 422);

  const raceSource = await create({ ...setup, name: `Origen concurrente ${tag}` });
  const raceDestination = await create({ ...setup, name: `Destino concurrente ${tag}`, width: 3, height: 3 });
  const [portalWrite, cropWrite] = await Promise.all([
    write(raceSource, { ...raceSource.map, portals: [{ x: 0, y: 0, targetMapId: raceDestination.id, targetX: 2, targetY: 2, facing: 'east' }] }),
    write(raceDestination, emptyMap({ ...raceDestination.map, width: 2, height: 2 })),
  ]);
  const outcomes = [portalWrite.status, cropWrite.status].sort();
  assert.equal(outcomes[0], 200);
  assert.ok([409, 422].includes(outcomes[1]), `La edición concurrente debe resolver el conflicto: ${outcomes}`);
});
