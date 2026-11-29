import { z } from 'zod';
import type { Account } from './account.js';

export const studioRevision = z.int().min(1).max(2147483647);
export const studioRevisionParam = z.coerce.number().pipe(studioRevision);
export type StudioCapability = 'read' | 'draft' | 'publish' | 'rollback' | 'roles';
export type StudioRole = 'GM' | 'ADMIN';

export const STUDIO_PERMISSIONS = {
  PLAYER: [],
  GM: ['read', 'draft'],
  ADMIN: ['read', 'draft', 'publish', 'rollback', 'roles'],
} as const satisfies Record<StudioRole | 'PLAYER', readonly StudioCapability[]>;

export interface StudioAccount extends Account {
  role: StudioRole;
  capabilities: readonly StudioCapability[];
}

export const STUDIO_MODULES = [
  { id: 'assets', title: 'Recursos', description: 'Sprites, iconos y conjuntos de teselas.' },
  { id: 'maps', title: 'Mapas', description: 'Capas, colisiones y puntos de aparición.' },
  { id: 'npcs', title: 'NPC y enemigos', description: 'Personajes, enemigos y tablas de botín.' },
  { id: 'items', title: 'Objetos', description: 'Equipo, consumibles y materiales.' },
  { id: 'quests', title: 'Misiones', description: 'Objetivos, diálogos y recompensas.' },
  { id: 'classes', title: 'Clases y habilidades', description: 'Arquetipos, progresión y acciones de combate.' },
  { id: 'peoples', title: 'Facciones y razas', description: 'Identidades, alianzas y clases disponibles.' },
] as const;

export type StudioModule = (typeof STUDIO_MODULES)[number];
