import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { browser } from './http-browser.mjs';

const gameUrl = process.env.SHERWOOD_TEST_URL ?? 'http://client';
const studioUrl = process.env.SHERWOOD_TEST_STUDIO_URL ?? 'http://studio';
const workspace = '/api/studio/workspace';
const auth = '/api/studio/auth';
const database = new PrismaClient();
const password = randomBytes(16).toString('hex');
const tag = randomBytes(6).toString('hex');
const account = role => ({ email: `${role.toLowerCase()}-${tag}@example.invalid`, password });

function setRole(email, role) {
  const command = fileURLToPath(new URL('../dist/set-staff-role.js', import.meta.url));
  execFileSync(process.execPath, [command, email, role]);
}

function bootstrap({ email, password }, args = [], env = process.env) {
  const command = fileURLToPath(new URL('../dist/bootstrap-studio-admin.js', import.meta.url));
  execFileSync(process.execPath, [command, ...args], { input: `${email}\n${password}\n`, env });
}

test('el Studio separa sus sesiones y comprueba el rol actual del equipo', { timeout: 20_000 }, async (t) => {
  const profiles = ['PLAYER', 'GM', 'ADMIN'].map(account);
  t.after(async () => {
    try { await database.user.deleteMany({ where: { email: { in: profiles.map(({ email }) => email) } } }); }
    finally { await database.$disconnect(); }
  });

  const playerGame = browser(gameUrl);
  const gmGame = browser(gameUrl);
  const playerStudio = browser(studioUrl);
  const gmStudio = browser(studioUrl);
  const adminStudio = browser(studioUrl);
  const [player, gm, admin] = profiles;
  assert.equal((await playerGame.fetchApi(workspace)).status, 404);
  assert.equal((await playerGame.fetchApi(`${auth}/login`, 'POST', player)).status, 404);
  assert.equal((await playerStudio.fetchApi('/api/auth/session')).status, 404);
  assert.equal((await playerStudio.fetchApi(`${auth}/register`, 'POST', player)).status, 404);
  assert.equal((await playerStudio.fetchApi(workspace)).status, 401);
  const index = await playerStudio.fetchApi('/');
  assert.equal(index.status, 200);
  assert.match(await index.text(), /<title>Sherwood Studio<\/title>/);

  for (const [client, credentials] of [[playerGame, player], [gmGame, gm]]) {
    assert.equal((await client.fetchApi('/api/auth/register', 'POST', credentials)).status, 201);
  }
  assert.equal((await playerStudio.fetchApi(`${auth}/login`, 'POST', player)).status, 403);
  assert.equal(playerStudio.cookies.size, 0);
  setRole(gm.email, 'GM');
  bootstrap(admin);

  const gmLogin = await gmStudio.fetchApi(`${auth}/login`, 'POST', gm);
  assert.equal(gmLogin.status, 200);
  const cookies = gmLogin.headers.getSetCookie();
  assert.ok(cookies.some(cookie => /^sherwood_studio_access=/.test(cookie) && cookie.includes('Path=/api/studio;')));
  assert.ok(cookies.every(cookie => cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict')));
  const gmResponse = await gmStudio.fetchApi(workspace);
  assert.equal(gmResponse.status, 200);
  const gmWorkspace = await gmResponse.json();
  assert.equal(gmWorkspace.account.role, 'GM');
  assert.deepEqual(gmWorkspace.account.capabilities, ['read', 'draft']);
  assert.deepEqual(gmWorkspace.modules.map(({ id }) => id), ['assets', 'maps', 'npcs', 'items', 'quests', 'classes']);

  const gameSession = gmGame.cookies.get('sherwood_access');
  const wrongAudience = browser(studioUrl);
  wrongAudience.cookies.set('sherwood_studio_access', gameSession);
  assert.equal((await wrongAudience.fetchApi(workspace)).status, 401);
  wrongAudience.cookies.set('sherwood_studio_refresh', gmGame.cookies.get('sherwood_refresh'));
  assert.equal((await wrongAudience.fetchApi(`${auth}/refresh`, 'POST')).status, 401);
  const studioRefresh = gmStudio.cookies.get('sherwood_studio_refresh');
  gmStudio.cookies.delete('sherwood_studio_access');
  assert.equal((await gmStudio.fetchApi(`${auth}/refresh`, 'POST')).status, 200);
  assert.notEqual(gmStudio.cookies.get('sherwood_studio_refresh'), studioRefresh);
  assert.equal((await gmStudio.fetchApi(`${auth}/logout`, 'POST')).status, 204);
  assert.equal((await gmStudio.fetchApi(workspace)).status, 401);
  assert.equal((await gmGame.fetchApi('/api/auth/session')).status, 200);
  assert.equal((await gmStudio.fetchApi(`${auth}/login`, 'POST', gm)).status, 200);

  await database.user.update({ where: { email: gm.email }, data: { role: 'PLAYER' } });
  assert.equal((await gmStudio.fetchApi(workspace)).status, 403);
  assert.equal((await gmStudio.fetchApi(`${auth}/refresh`, 'POST')).status, 403);
  setRole(gm.email, 'PLAYER');
  assert.equal((await gmStudio.fetchApi(workspace)).status, 401);

  assert.equal((await adminStudio.fetchApi(`${auth}/login`, 'POST', admin)).status, 200);
  const adminResponse = await adminStudio.fetchApi(workspace);
  assert.equal(adminResponse.status, 200);
  assert.deepEqual((await adminResponse.json()).account.capabilities, ['read', 'draft', 'publish', 'rollback', 'roles']);

  const developmentAdmin = { ...admin, password: 'test' };
  assert.throws(() => bootstrap(developmentAdmin, ['--reset']));
  assert.throws(() => bootstrap(developmentAdmin, ['--reset', '--allow-weak-dev'], {
    ...process.env, COOKIE_SECURE: 'true',
  }));
  bootstrap(developmentAdmin, ['--reset', '--allow-weak-dev']);
  assert.equal((await adminStudio.fetchApi(workspace)).status, 401);
  assert.equal((await adminStudio.fetchApi(`${auth}/login`, 'POST', admin)).status, 401);
  assert.equal((await adminStudio.fetchApi(`${auth}/login`, 'POST', developmentAdmin)).status, 200);
  assert.equal((await (await adminStudio.fetchApi(workspace)).json()).account.role, 'ADMIN');
});
