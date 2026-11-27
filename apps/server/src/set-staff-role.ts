import { PrismaClient } from '@prisma/client';

const [email, role, ...extra] = process.argv.slice(2);
if (!email?.trim() || (role !== 'PLAYER' && role !== 'GM' && role !== 'ADMIN') || extra.length) {
  console.error('Uso: pnpm staff:role correo GM|ADMIN|PLAYER');
  process.exit(1);
}

const database = new PrismaClient();
try {
  const account = await database.$transaction(async (transaction) => {
    const user = await transaction.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, email: true },
    });
    if (!user) return null;
    await transaction.user.update({ where: { id: user.id }, data: { role } });
    if (role === 'PLAYER') {
      await transaction.session.deleteMany({ where: { userId: user.id, scope: 'STUDIO' } });
    }
    return user;
  });
  if (account) console.log(`${account.email} · ${role}`);
  else {
    console.error('La cuenta indicada no existe.');
    process.exitCode = 1;
  }
} finally {
  await database.$disconnect();
}
