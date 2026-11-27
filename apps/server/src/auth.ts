import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import type { PrismaClient, Role, SessionScope } from '@prisma/client';
import { characterId, credentials } from '@sherwood/shared';
import type { Account } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import type { createClient } from 'redis';
import { isUniqueConflict } from './database.js';

const ACCESS_SECONDS = 15 * 60;
const RATE_WINDOW = 15 * 60;
const ISSUER = 'sherwood';
const accountFields = { id: true, email: true } as const;
const staffRoles: Role[] = ['GM', 'ADMIN'];

interface AuthSurface {
  scope: SessionScope;
  audience: string;
  prefix: string;
  accessCookie: string;
  accessPath: string;
  refreshCookie: string;
  duration: number;
}

const GAME: AuthSurface = {
  scope: 'GAME', audience: 'sherwood-game', prefix: '/api/auth',
  accessCookie: 'sherwood_access', accessPath: '/', refreshCookie: 'sherwood_refresh',
  duration: 7 * 24 * 60 * 60,
};
const STUDIO: AuthSurface = {
  scope: 'STUDIO', audience: 'sherwood-studio', prefix: '/api/studio/auth',
  accessCookie: 'sherwood_studio_access', accessPath: '/api/studio', refreshCookie: 'sherwood_studio_refresh',
  duration: 8 * 60 * 60,
};
const rateScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  if count <= tonumber(ARGV[2]) then return 0 end
  return redis.call('TTL', KEYS[1])
`;

export interface AuthSession {
  id: string;
  user: Account & { role: Role };
  expiresAt: Date;
}

declare module 'fastify' {
  interface FastifyRequest {
    accountSession: AuthSession | null;
  }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function publicAccount({ id, email }: Account): Account {
  return { id, email };
}

function canUseSurface(role: Role, surface: AuthSurface) {
  return surface.scope === 'GAME' || staffRoles.includes(role);
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      });
  });
}

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt)).toString('hex')}`;
}

async function verifyPassword(password: string, stored: string) {
  const [salt, hex] = stored.split(':');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const provided = await derive(password, salt);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

export function originMatches(origin: string | undefined, protocol: string, host: string | undefined) {
  return origin === undefined || origin === `${protocol}://${host}`;
}

export async function registerAuth(
  app: FastifyInstance,
  database: PrismaClient,
  redis: Pick<ReturnType<typeof createClient>, 'eval'>,
  onLogout: (sessionId: string) => void,
) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) {
    throw new Error('AUTH_SECRET debe contener 64 caracteres hexadecimales.');
  }
  const key = Buffer.from(secret, 'hex');
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: process.env.COOKIE_SECURE === 'true',
  };
  const dummyHash = await hashPassword(randomBytes(32).toString('hex'));
  const sessionFields = { id: true, expiresAt: true, user: { select: { ...accountFields, role: true } } } as const;
  app.register(cookie, { hook: 'onRequest' });
  app.decorateRequest('accountSession', null);

  function unauthorized(reply: FastifyReply) {
    return reply.code(401).send({ message: 'Tu sesión ha caducado. Vuelve a entrar.' });
  }

  function staffOnly(reply: FastifyReply) {
    return reply.code(403).send({ message: 'El Studio requiere una cuenta GM o ADMIN.' });
  }

  async function accessId(token: string | undefined, surface: AuthSurface) {
    if (!token) return undefined;
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: surface.audience,
        requiredClaims: ['exp', 'sid'],
      });
      return typeof payload.sid === 'string' && characterId.safeParse(payload.sid).success ? payload.sid : undefined;
    } catch {
      return undefined;
    }
  }

  async function findSession(token: string | undefined, surface: AuthSurface) {
    const id = await accessId(token, surface);
    if (!id) return null;
    return database.session.findUnique({
      where: { id, scope: surface.scope, expiresAt: { gt: new Date() } },
      select: sessionFields,
    });
  }

  async function setSessionCookies(reply: FastifyReply, session: AuthSession, refresh: string, surface: AuthSurface) {
    const maxAge = Math.max(0, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));
    const accessAge = Math.min(ACCESS_SECONDS, maxAge);
    const access = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(ISSUER)
      .setAudience(surface.audience)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + accessAge)
      .sign(key);
    reply.setCookie(surface.accessCookie, access, { ...cookieOptions, path: surface.accessPath, maxAge: accessAge });
    reply.setCookie(surface.refreshCookie, refresh, { ...cookieOptions, path: surface.prefix, maxAge });
  }

  async function openSession(reply: FastifyReply, userId: string, surface: AuthSurface) {
    const refresh = randomBytes(32).toString('base64url');
    const session = await database.session.create({
      data: {
        userId, refreshHash: digest(refresh), scope: surface.scope,
        expiresAt: new Date(Date.now() + 1000 * surface.duration),
      },
      select: sessionFields,
    });
    await setSessionCookies(reply, session, refresh, surface);
    return publicAccount(session.user);
  }

  function protectOrigin(request: FastifyRequest, reply: FastifyReply, done: () => void) {
    reply.header('Cache-Control', 'no-store');
    if (originMatches(request.headers.origin, request.protocol, request.host)) done();
    else void reply.code(403).send({ message: 'El origen de la solicitud no está permitido.' });
  }

  async function requireSession(request: FastifyRequest, reply: FastifyReply) {
    request.accountSession = await findSession(request.cookies[GAME.accessCookie], GAME);
    if (!request.accountSession) return unauthorized(reply);
  }

  async function limit(keys: Array<[string, number]>, reply: FastifyReply) {
    const waits = await Promise.all(keys.map(async ([keyPart, maximum]) => Number(await redis.eval(rateScript, {
      keys: [`sherwood:auth:${keyPart}`],
      arguments: [String(RATE_WINDOW), String(maximum)],
    }))));
    const seconds = Math.max(...waits);
    if (seconds <= 0) return false;
    reply.header('Retry-After', String(seconds))
      .code(429).send({ message: 'Demasiados intentos. Espera unos minutos antes de volver a probar.' });
    return true;
  }

  app.post('/api/auth/register', { onRequest: protectOrigin }, async (request, reply) => {
    const parsed = credentials.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message });
    if (await limit([[`register:${request.ip}`, 15]], reply)) return;
    const { email, password } = parsed.data;
    try {
      const user = await database.user.create({
        data: { email, passwordHash: await hashPassword(password) },
        select: accountFields,
      });
      return reply.code(201).send(await openSession(reply, user.id, GAME));
    } catch (error) {
      if (isUniqueConflict(error)) return reply.code(409).send({ message: 'Ya existe una cuenta con ese correo.' });
      throw error;
    }
  });

  app.get('/api/auth/session', { onRequest: protectOrigin, preHandler: requireSession }, (request) => (
    publicAccount(request.accountSession!.user)
  ));

  function registerSessionRoutes(surface: AuthSurface) {
    const options = { onRequest: protectOrigin };
    app.post(`${surface.prefix}/login`, options, async (request, reply) => {
      const parsed = credentials.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ message: 'Revisa el correo y la contraseña.' });
      const { email, password } = parsed.data;
      if (await limit([[`login:ip:${request.ip}`, 40], [`login:email:${digest(email)}`, 8]], reply)) return;
      const user = await database.user.findUnique({
        where: { email },
        select: { id: true, passwordHash: true, role: true },
      });
      const valid = await verifyPassword(password, user?.passwordHash ?? dummyHash);
      if (!user || !valid) return reply.code(401).send({ message: 'El correo o la contraseña son incorrectos.' });
      if (!canUseSurface(user.role, surface)) return staffOnly(reply);
      return openSession(reply, user.id, surface);
    });

    app.post(`${surface.prefix}/refresh`, options, async (request, reply) => {
      const refresh = request.cookies[surface.refreshCookie];
      if (!refresh) return unauthorized(reply);
      const currentHash = digest(refresh);
      const session = await database.session.findUnique({
        where: { refreshHash: currentHash, scope: surface.scope, expiresAt: { gt: new Date() } },
        select: sessionFields,
      });
      if (!session) return unauthorized(reply);
      if (!canUseSurface(session.user.role, surface)) return staffOnly(reply);
      const next = randomBytes(32).toString('base64url');
      const rotated = await database.session.updateMany({
        where: {
          id: session.id, scope: surface.scope, refreshHash: currentHash, expiresAt: { gt: new Date() },
          ...(surface.scope === 'STUDIO' ? { user: { role: { in: staffRoles } } } : {}),
        },
        data: { refreshHash: digest(next) },
      });
      if (!rotated.count) return unauthorized(reply);
      await setSessionCookies(reply, session, next, surface);
      return publicAccount(session.user);
    });

    app.post(`${surface.prefix}/logout`, options, async (request, reply) => {
      const session = await findSession(request.cookies[surface.accessCookie], surface);
      const refresh = request.cookies[surface.refreshCookie];
      const id = session?.id ?? (refresh ? (await database.session.findUnique({
        where: { refreshHash: digest(refresh), scope: surface.scope },
        select: { id: true },
      }))?.id : undefined);
      if (id) {
        await database.session.deleteMany({ where: { id, scope: surface.scope } });
        if (surface.scope === 'GAME') onLogout(id);
      }
      return reply
        .clearCookie(surface.accessCookie, { ...cookieOptions, path: surface.accessPath })
        .clearCookie(surface.refreshCookie, { ...cookieOptions, path: surface.prefix })
        .code(204).send();
    });
  }

  registerSessionRoutes(GAME);
  registerSessionRoutes(STUDIO);

  return {
    requireSession,
    protectOrigin,
    studioSession: (request: FastifyRequest) => findSession(request.cookies[STUDIO.accessCookie], STUDIO),
    socketSession: (header: string | undefined) => (
      findSession(header ? app.parseCookie(header)[GAME.accessCookie] : undefined, GAME)
    ),
  };
}
