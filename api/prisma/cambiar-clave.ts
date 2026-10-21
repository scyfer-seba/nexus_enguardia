/**
 * Cambiar la contraseña de un usuario.
 *
 * La aplicación aún no expone esta acción, así que se hace por aquí. Corre como
 * dueño del esquema (DIRECT_URL): RLS no aplica y se puede tocar cualquier
 * tenant. Hashea con Argon2id, igual que el login.
 *
 *   npm run clave -- <email> <nueva-contraseña>
 *   npx tsx prisma/cambiar-clave.ts <email> <nueva-contraseña>
 */
import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

const email = process.argv[2]?.toLowerCase().trim();
const clave = process.argv[3];

async function main() {
  if (!email || !clave) {
    console.error('Uso: npm run clave -- <email> <nueva-contraseña>');
    process.exit(1);
  }
  if (clave.length < 8) {
    console.error('La contraseña debe tener al menos 8 caracteres.');
    process.exit(1);
  }

  const u = await db.usuario.findFirst({ where: { email } });
  if (!u) {
    console.error(`No existe ningún usuario con el correo ${email}.`);
    process.exit(1);
  }

  await db.usuario.update({
    where: { id: u.id },
    // Se limpia el bloqueo por intentos fallidos, por si venía trabado.
    data: { passwordHash: await hash(clave), intentosFallidos: 0, bloqueadoHasta: null },
  });

  console.log(`Contraseña actualizada para ${email}. Ya puedes entrar con la nueva.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
