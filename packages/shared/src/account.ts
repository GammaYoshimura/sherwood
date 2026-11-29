import { z } from 'zod';

export const CLASSES = {
  warrior: 'Guerrero',
  mage: 'Mago',
  rogue: 'Pícaro',
  cleric: 'Clérigo',
} as const;

export const APPEARANCES = {
  amber: { name: 'Ámbar', color: 0xf6c776 },
  river: { name: 'Río', color: 0x94d3cf },
  orchid: { name: 'Orquídea', color: 0xd4a5e2 },
} as const;

export const CHARACTER_LIMIT = 4;

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Introduce un correo válido.'));
const password = z.string().min(12, 'La contraseña debe tener al menos 12 caracteres.').max(128);
export const credentials = z.object({ email, password });
export const developmentStudioCredentials = z.object({ email, password: z.string().min(1).max(128) });

export const characterId = z.uuid();
export const characterInput = z.object({
  name: z.string().normalize('NFKC').trim().regex(
    /^[a-záéíóúüñ0-9]{3,18}$/iu,
    'Usa de 3 a 18 letras o números en el nombre.',
  ),
  classId: z.union([z.enum(['warrior', 'mage', 'rogue', 'cleric']), z.uuid()]),
  spriteId: z.enum(['amber', 'river', 'orchid']),
  raceId: z.uuid().optional(),
  factionId: z.uuid().optional(),
});

export type Credentials = z.infer<typeof credentials>;
export type CharacterInput = z.infer<typeof characterInput>;

export interface CharacterProfile {
  id: string;
  name: string;
  classId: string;
  spriteId: string;
  raceId?: string | null;
  factionId?: string | null;
}

export interface Account {
  id: string;
  email: string;
}
