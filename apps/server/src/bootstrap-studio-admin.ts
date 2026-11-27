import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { credentials, developmentStudioCredentials } from '@sherwood/shared';
import { isUniqueConflict } from './database.js';
import { allowsDevelopmentPasswords, hashPassword } from './password.js';

const args = process.argv.slice(2);
const reset = args.includes('--reset');
const weakDevelopmentPassword = args.includes('--allow-weak-dev');

if (args.some((arg) => arg !== '--reset' && arg !== '--allow-weak-dev')) {
  console.error('Uso: pnpm staff:bootstrap [--reset] [--allow-weak-dev]');
  process.exit(1);
}
if (weakDevelopmentPassword && !allowsDevelopmentPasswords()) {
  console.error('La opción --allow-weak-dev requiere un entorno de desarrollo con COOKIE_SECURE=false.');
  process.exit(1);
}

const [email, password, ...rest] = readFileSync(0, 'utf8').split(/\r?\n/);
const schema = weakDevelopmentPassword ? developmentStudioCredentials : credentials;
const parsed = schema.safeParse({ email, password });
if (!parsed.success || rest.some(Boolean)) {
  console.error(weakDevelopmentPassword
    ? 'Introduce un correo válido y una contraseña de 1 a 128 caracteres.'
    : 'Introduce un correo válido y una contraseña de 12 a 128 caracteres.');
  process.exit(1);
}

const database = new PrismaClient();
const accountEmail = parsed.data.email;
try {
  const passwordHash = await hashPassword(parsed.data.password);
  if (reset) {
    const updated = await database.$transaction(async (transaction) => {
      const result = await transaction.user.updateMany({
        where: { email: accountEmail, role: 'ADMIN' },
        data: { passwordHash },
      });
      if (!result.count) return false;
      await transaction.session.deleteMany({ where: { user: { email: accountEmail } } });
      return true;
    });
    if (!updated) {
      console.error('La cuenta indicada debe existir y tener rol ADMIN para usar --reset.');
      process.exitCode = 1;
    }
  } else {
    await database.user.create({ data: { email: accountEmail, passwordHash, role: 'ADMIN' } });
  }
  if (!process.exitCode) console.log(`${accountEmail} · ADMIN`);
} catch (error) {
  if (!isUniqueConflict(error)) throw error;
  console.error('El correo ya está en uso. Para cambiar la contraseña de un ADMIN existente, usa --reset.');
  process.exitCode = 1;
} finally {
  await database.$disconnect();
}
