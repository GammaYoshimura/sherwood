import type { PrismaClient } from '@prisma/client';
import { STUDIO_MODULES, STUDIO_PERMISSIONS } from '@sherwood/shared';
import type { StudioAccount, StudioCapability } from '@sherwood/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { registerAuth } from './auth.js';
import { registerStudioAssets } from './studio-assets.js';
import { registerStudioMaps } from './studio-maps.js';
import { registerStudioItems } from './studio-items.js';
import { registerStudioEncounters } from './studio-encounters.js';
import { registerWorldMapStudio } from './world-maps.js';

declare module 'fastify' {
  interface FastifyRequest {
    studioAccount: StudioAccount | null;
  }
}

export function registerStudio(app: FastifyInstance, database: PrismaClient, auth: Awaited<ReturnType<typeof registerAuth>>) {
  app.decorateRequest('studioAccount', null);

  function requireCapability(capability: StudioCapability) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const session = await auth.studioSession(request);
      if (!session) return reply.code(401).send({ message: 'Inicia sesión para abrir el Studio.' });
      const { id, email, role } = session.user;
      const capabilities: readonly StudioCapability[] = STUDIO_PERMISSIONS[role];
      if (role === 'PLAYER' || !capabilities.includes(capability)) {
        return reply.code(403).send({ message: 'Tu cuenta no tiene acceso a esta operación del Studio.' });
      }
      request.studioAccount = { id, email, role, capabilities };
    };
  }

  app.get('/api/studio/workspace', {
    onRequest: auth.protectOrigin,
    preHandler: requireCapability('read'),
  }, (request) => ({ account: request.studioAccount!, modules: STUDIO_MODULES }));
  registerStudioAssets(app, database, auth.protectOrigin, requireCapability('read'), requireCapability('draft'));
  registerStudioMaps(app, database, auth.protectOrigin, requireCapability('read'), requireCapability('draft'));
  registerStudioItems(app, database, auth.protectOrigin, requireCapability('read'), requireCapability('draft'));
  registerStudioEncounters(app, database, auth.protectOrigin, requireCapability('read'), requireCapability('draft'));
  registerWorldMapStudio(app, database, auth.protectOrigin, requireCapability('read'), requireCapability('publish'));
}
