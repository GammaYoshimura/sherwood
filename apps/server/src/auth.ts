import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import cookie from '@fastify/cookie';
import type { PrismaClient } from '@prisma/client';
import { characterId, credentials } from '@sherwood/shared';
import type { Account } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import type { createClient } from 'redis';
import { isUniqueConflict } from './database.js';

const ACCESS_COOKIE = 'sherwood_access';
const REFRESH_COOKIE = 'sherwood_refresh';
const ACCESS_SECONDS = 15 * 60;
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const RATE_WINDOW = 15 * 60;
const ISSUER = 'sherwood';
const AUDIENCE = 'sherwood-game';
const accountFields = { id: true, email: true } as const;
const rateScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  if count <= tonumber(ARGV[2]) then return 0 end
  return redis.call('TTL', KEYS[1])
`;

export interface AuthSession {
  id: string;
  user: Account;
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
  const accessOptions = { ...cookieOptions, path: '/' };
  const refreshOptions = { ...cookieOptions, path: '/api/auth' };
  const dummyHash = await hashPassword(randomBytes(32).toString('hex'));
  const sessionFields = { id: true, expiresAt: true, user: { select: accountFields } } as const;
  app.register(cookie, { hook: 'onRequest' });
  app.decorateRequest('accountSession', null);

  function unauthorized(reply: FastifyReply) {
    return reply.code(401).send({ message: 'Tu sesión ha caducado. Vuelve a entrar.' });
  }

  async function accessId(token: string | undefined) {
    if (!token) return undefined;
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
        requiredClaims: ['exp', 'sid'],
      });
      return typeof payload.sid === 'string' && characterId.safeParse(payload.sid).success ? payload.sid : undefined;
    } catch {
      return undefined;
    }
  }

  async function findSession(token: string | undefined) {
    const id = await accessId(token);
    if (!id) return null;
    return database.session.findUnique({
      where: { id, expiresAt: { gt: new Date() } },
      select: sessionFields,
    });
  }

  async function setSessionCookies(reply: FastifyReply, session: AuthSession, refresh: string) {
    const maxAge = Math.max(0, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));
    const accessAge = Math.min(ACCESS_SECONDS, maxAge);
    const access = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + accessAge)
      .sign(key);
    reply.setCookie(ACCESS_COOKIE, access, { ...accessOptions, maxAge: accessAge });
    reply.setCookie(REFRESH_COOKIE, refresh, { ...refreshOptions, maxAge });
  }

  async function openSession(reply: FastifyReply, userId: string) {
    const refresh = randomBytes(32).toString('base64url');
    const session = await database.session.create({
      data: { userId, refreshHash: digest(refresh), expiresAt: new Date(Date.now() + 1000 * SESSION_SECONDS) },
      select: sessionFields,
    });
    await setSessionCookies(reply, session, refresh);
    return session.user;
  }

  function protectOrigin(request: FastifyRequest, reply: FastifyReply, done: () => void) {
    reply.header('Cache-Control', 'no-store');
    if (originMatches(request.headers.origin, request.protocol, request.host)) done();
    else void reply.code(403).send({ message: 'El origen de la solicitud no está permitido.' });
  }

  async function requireSession(request: FastifyRequest, reply: FastifyReply) {
    request.accountSession = await findSession(request.cookies[ACCESS_COOKIE]);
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
      return reply.code(201).send(await openSession(reply, user.id));
    } catch (error) {
      if (isUniqueConflict(error)) return reply.code(409).send({ message: 'Ya existe una cuenta con ese correo.' });
      throw error;
    }
  });

  app.post('/api/auth/login', { onRequest: protectOrigin }, async (request, reply) => {
    const parsed = credentials.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: 'Revisa el correo y la contraseña.' });
    const { email, password } = parsed.data;
    if (await limit([[`login:ip:${request.ip}`, 40], [`login:email:${digest(email)}`, 8]], reply)) return;
    const user = await database.user.findUnique({
      where: { email },
      select: { id: true, passwordHash: true },
    });
    const valid = await verifyPassword(password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) return reply.code(401).send({ message: 'El correo o la contraseña son incorrectos.' });
    return openSession(reply, user.id);
  });

  app.get('/api/auth/session', { onRequest: protectOrigin, preHandler: requireSession }, (request) => (
    request.accountSession!.user
  ));

  app.post('/api/auth/refresh', { onRequest: protectOrigin }, async (request, reply) => {
    const refresh = request.cookies[REFRESH_COOKIE];
    if (!refresh) return unauthorized(reply);
    const currentHash = digest(refresh);
    const now = new Date();
    const session = await database.session.findUnique({
      where: { refreshHash: currentHash, expiresAt: { gt: now } },
      select: sessionFields,
    });
    if (!session) return unauthorized(reply);
    const next = randomBytes(32).toString('base64url');
    const rotated = await database.session.updateMany({
      where: { id: session.id, refreshHash: currentHash, expiresAt: { gt: new Date() } },
      data: { refreshHash: digest(next) },
    });
    if (!rotated.count) return unauthorized(reply);
    await setSessionCookies(reply, session, next);
    return session.user;
  });

  app.post('/api/auth/logout', { onRequest: protectOrigin }, async (request, reply) => {
    const session = await findSession(request.cookies[ACCESS_COOKIE]);
    const refresh = request.cookies[REFRESH_COOKIE];
    const id = session?.id ?? (refresh ? (await database.session.findUnique({
      where: { refreshHash: digest(refresh) },
      select: { id: true },
    }))?.id : undefined);
    if (id) {
      await database.session.deleteMany({ where: { id } });
      onLogout(id);
    }
    return reply.clearCookie(ACCESS_COOKIE, accessOptions).clearCookie(REFRESH_COOKIE, refreshOptions).code(204).send();
  });

  return {
    requireSession,
    protectOrigin,
    socketSession: (header: string | undefined) => findSession(header ? app.parseCookie(header)[ACCESS_COOKIE] : undefined),
  };
}
