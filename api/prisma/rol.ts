/**
 * Crear o actualizar un rol y su conjunto de permisos.
 *
 * La app permite editar la matriz de permisos de los roles NO de sistema, pero
 * este script sirve para dejar un rol listo de una vez.
 *
 *   npm run rol -- "<Nombre del rol>" "<permisos>"
 *
 * <permisos> admite:
 *   - lista separada por comas:            "doc.ver,doc.subir,doc.descargar"
 *   - todos menos algunos:                 "TODOS_MENOS:adm.usuarios,adm.roles,adm.config"
 *   - todos:                               "TODOS"
 *
 * Corre como dueño del esquema (DIRECT_URL).
 */
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

const nombre = process.argv[2]?.trim();
const specPermisos = (process.argv[3] ?? '').trim();

async function main() {
  if (!nombre || !specPermisos) {
    console.error('Uso: npm run rol -- "<Nombre del rol>" "<permisos | TODOS | TODOS_MENOS:a,b>"');
    process.exit(1);
  }

  const tenant = await db.tenant.findFirst();
  if (!tenant) { console.error('No hay ningún tenant.'); process.exit(1); }

  const catalogo = await db.permiso.findMany();
  const todas = catalogo.map((p) => p.clave);

  let claves: string[];
  if (specPermisos === 'TODOS') {
    claves = todas;
  } else if (specPermisos.startsWith('TODOS_MENOS:')) {
    const excluir = new Set(specPermisos.slice('TODOS_MENOS:'.length).split(',').map((s) => s.trim()).filter(Boolean));
    claves = todas.filter((c) => !excluir.has(c));
  } else {
    claves = specPermisos.split(',').map((s) => s.trim()).filter(Boolean);
  }

  const desconocidas = claves.filter((c) => !todas.includes(c));
  if (desconocidas.length) {
    console.error(`Permisos que no existen: ${desconocidas.join(', ')}`);
    console.error(`Disponibles: ${todas.join(', ')}`);
    process.exit(1);
  }

  const rol = await db.rol.upsert({
    where: { tenantId_nombre: { tenantId: tenant.id, nombre } },
    update: {},
    create: { tenantId: tenant.id, nombre, sistema: false },
  });

  if (rol.sistema) {
    console.error(`El rol "${nombre}" es de sistema y no se puede modificar desde aquí.`);
    process.exit(1);
  }

  const permisos = catalogo.filter((p) => claves.includes(p.clave));
  await db.rolPermiso.deleteMany({ where: { rolId: rol.id } });
  await db.rolPermiso.createMany({
    data: permisos.map((p) => ({ rolId: rol.id, permisoId: p.id })),
    skipDuplicates: true,
  });

  console.log(`Rol "${nombre}" listo con ${permisos.length} permiso(s):`);
  console.log('  ' + permisos.map((p) => p.clave).sort().join(', '));
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
