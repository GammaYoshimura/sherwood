import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { frameRect, gridSize, MAX_PNG_BYTES, MAX_PNG_EDGE } from '@sherwood/shared';
import { PNG } from 'pngjs';
import { browser } from './http-browser.mjs';

const game = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studio = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';
const endpoint = '/api/studio/assets';
const database = new PrismaClient();
const tag = randomBytes(6).toString('hex');
const email = `asset-editor-${tag}@example.invalid`;
const password = randomBytes(20).toString('hex');
const name = `Hoja ${tag}`;

function png(width, height, fill = 63) {
  const image = new PNG({ width, height });
  image.data.fill(fill);
  return PNG.sync.write(image);
}

test('biblioteca privada, PNG, cuadrícula y revisiones con dos editores', { timeout: 20_000 }, async (t) => {
  const uploaded = [];
  t.after(async () => {
    try {
      await database.studioAsset.deleteMany({ where: { id: { in: uploaded } } });
      for (const id of uploaded) await rm(join(process.env.STUDIO_ASSET_DIR, id), { recursive: true, force: true });
      await database.user.deleteMany({ where: { email } });
    } finally { await database.$disconnect(); }
  });

  const anonymous = browser(studio);
  assert.equal((await anonymous.fetchApi(endpoint)).status, 401);
  assert.equal((await anonymous.fetchApi(`${endpoint}/upload`, 'POST', png(8, 8))).status, 401);
  assert.equal((await browser(game).fetchApi(endpoint)).status, 404);
  const created = await browser(game).fetchApi('/api/auth/register', 'POST', { email, password });
  assert.equal(created.status, 201);
  const { id: authorId } = await created.json();
  await database.user.update({ where: { id: authorId }, data: { role: 'GM' } });
  const first = browser(studio);
  const second = browser(studio);
  for (const editor of [first, second]) {
    assert.equal((await editor.fetchApi('/api/studio/auth/login', 'POST', { email, password })).status, 200);
  }
  const url = `${endpoint}/upload?name=${encodeURIComponent(name)}&category=character`;
  assert.equal((await first.fetchApi(url, 'POST', Buffer.from('Esto no es una imagen PNG.'))).status, 415);
  assert.equal((await first.fetchApi(url, 'POST', Buffer.alloc(MAX_PNG_BYTES + 1))).status, 413);
  assert.equal((await first.fetchApi(url, 'POST', png(MAX_PNG_EDGE + 1, 1))).status, 422);
  assert.equal(await database.studioAsset.count({ where: { name } }), 0);

  async function upload(data, category = 'character') {
    const response = await first.fetchApi(url.replace('category=character', `category=${category}`), 'POST', data);
    assert.equal(response.status, 201);
    const asset = await response.json();
    uploaded.push(asset.id);
    return asset;
  }
  const source = png(172, 36);
  const asset = await upload(source);
  const duplicate = await upload(png(172, 36, 128), 'icon');
  assert.notEqual(asset.id, duplicate.id);
  assert.equal((await anonymous.fetchApi(`${endpoint}/${asset.id}/image/source`)).status, 401);
  const image = await first.fetchApi(`${endpoint}/${asset.id}/image/source`);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.compare(source, Buffer.from(await image.arrayBuffer())), 0);
  const thumbnail = PNG.sync.read(Buffer.from(await (await first.fetchApi(`${endpoint}/${asset.id}/image/thumbnail`)).arrayBuffer()));
  assert.equal(thumbnail.width, 96);
  assert.ok(Math.abs(thumbnail.width / thumbnail.height - 172 / 36) < 0.1);
  const listing = await first.fetchApi(`${endpoint}?category=icon&q=${tag.toUpperCase()}`);
  assert.deepEqual((await listing.json()).assets.map(({ id }) => id), [duplicate.id]);

  for (const cell of [16, 32, 64]) {
    const grid = { width: cell, height: cell, margin: 0, spacing: 0 };
    assert.deepEqual(gridSize(128, 128, grid), { columns: 128 / cell, rows: 128 / cell });
  }
  const grid = { width: 32, height: 32, margin: 2, spacing: 2 };
  assert.deepEqual(frameRect(0, 5, grid), { x: 2, y: 2, width: 32, height: 32 });
  assert.deepEqual(frameRect(4, 5, grid), { x: 138, y: 2, width: 32, height: 32 });
  const metadata = {
    grid, anchor: { x: 0.5, y: 0.9 },
    animations: { idle: { frames: [0, 1], fps: 8, loop: true }, die: { frames: [3, 4], fps: 7, loop: false } },
    provenance: { author: 'Equipo', license: 'Propia', source: 'Prueba de integración' },
  };
  const edit = { name, category: 'character', revision: 1, metadata };
  const saved = await first.fetchApi(`${endpoint}/${asset.id}`, 'PUT', edit);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).revision, 2);
  assert.equal((await second.fetchApi(`${endpoint}/${asset.id}`, 'PUT', edit)).status, 409);
  const refreshed = await (await second.fetchApi(`${endpoint}/${asset.id}`)).json();
  assert.deepEqual(refreshed.metadata, metadata);
  assert.equal((await second.fetchApi(`${endpoint}/${asset.id}`, 'PUT', {
    ...edit, revision: refreshed.revision, name: name + ' editada',
  })).status, 200);
  const versions = await database.studioAssetRevision.findMany({
    where: { assetId: asset.id }, orderBy: { revision: 'asc' },
  });
  assert.deepEqual(versions.map(({ revision, authorId: author }) => ({ revision, author })), [
    { revision: 1, author: authorId }, { revision: 2, author: authorId }, { revision: 3, author: authorId },
  ]);
  assert.ok(versions.every(({ changedAt }) => changedAt instanceof Date));
});
