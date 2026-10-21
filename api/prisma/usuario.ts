/**
 * Crear o actualizar un usuario.
 *
 * La app crea usuarios pero no fija la contraseña; este script sí.
 *
 *   npm run usuario -- <email> <contraseña> "<Nombre completo>" "<Rol>"
 *
 * Si el usuario ya existe, se actualizan nombre, rol y contraseña.
 * Corre como dueño del esquema (DIRECT_URL).
 */
import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

const email = process.argv[2]?.toLowerCase().trim();
const clave = process.argv[3];
const nombre = process.argv[4]?.trim();
const rolNombre = process.argv[5]?.trim();

async function main() {
  if (!email || !clave || !nombre || !rolNombre) {
    console.error('Uso: npm run usuario -- <email> <contraseña> "<Nombre completo>" "<Rol>"');
    process.exit(1);
  }
  if (clave.length < 8) { console.error('La contraseña debe tener al menos 8 caracteres.'); process.exit(1); }

  const tenant = await db.tenant.findFirst();
  if (!tenant) { console.error('No hay ningún tenant.'); process.exit(1); }

  const rol = await db.rol.findFirst({ where: { tenantId: tenant.id, nombre: rolNombre } });
  if (!rol) {
    console.error(`No existe el rol "${rolNombre}". Créalo primero:  npm run rol -- "${rolNombre}" "<permisos>"`);
    process.exit(1);
  }

  const passwordHash = await hash(clave);
  const u = await db.usuario.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email } },
    update: { nombre, rolId: rol.id, passwordHash, activo: true, intentosFallidos: 0, bloqueadoHasta: null },
    create: { tenantId: tenant.id, email, nombre, rolId: rol.id, passwordHash },
  });

  console.log(`Usuario ${email} listo — ${nombre} · rol "${rolNombre}" (${u.id}).`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
