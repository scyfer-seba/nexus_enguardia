/**
 * Vaciar la plataforma.
 *
 * Borra los datos operativos —trabajadores, documentos, versiones, alertas,
 * comentarios y bitácora— y deja en pie lo que hace falta para seguir
 * trabajando: permisos, roles, usuarios y tipos de documento.
 *
 * Es lo que se necesita después de probar con las semillas de ejemplo: la
 * plataforma queda limpia pero utilizable, sin tener que recrear la cuenta ni
 * reconfigurar el catálogo documental.
 *
 *   npm run db:limpiar                     # pide confirmación
 *   npm run db:limpiar -- --si             # sin preguntar (CI)
 *   npm run db:limpiar -- --todo           # también cargos e instalaciones
 *   npm run db:limpiar -- --tipos          # también los tipos de documento
 *
 * Lo que este script NO hace: borrar los archivos del bucket. Se explica al
 * final cómo hacerlo, porque es una operación irreversible sobre datos que
 * pueden ser de un cliente real y no debe ocurrir por accidente.
 */
import { PrismaClient } from '@prisma/client';
import { createInterface } from 'node:readline/promises';

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

const args = process.argv.slice(2);
const sinPreguntar = args.includes('--si') || args.includes('-y');
const borrarOrganizacion = args.includes('--todo');
const borrarTipos = args.includes('--tipos') || borrarOrganizacion;

async function main() {
  const antes = await inventario();

  if (antes.trabajadores + antes.documentos === 0 && !borrarOrganizacion) {
    console.log('La plataforma ya está vacía. No hay nada que borrar.');
    return;
  }

  console.log('\nSe va a borrar:');
  console.log(`  ${antes.documentos} documento(s) y ${antes.versiones} versión(es)`);
  console.log(`  ${antes.trabajadores} trabajador(es)`);
  console.log(`  ${antes.alertas} alerta(s) · ${antes.comentarios} comentario(s) · ${antes.bitacora} registro(s) de bitácora`);
  if (borrarOrganizacion) console.log(`  ${antes.cargos} cargo(s) y ${antes.instalaciones} instalación(es)`);
  if (borrarTipos) console.log(`  ${antes.tipos} tipo(s) de documento`);

  console.log('\nSe conserva:');
  console.log(`  ${antes.usuarios} usuario(s) y sus roles — podrás seguir entrando con tu cuenta`);
  if (!borrarTipos) console.log(`  ${antes.tipos} tipo(s) de documento`);
  if (!borrarOrganizacion) console.log(`  ${antes.cargos} cargo(s) y ${antes.instalaciones} instalación(es)`);

  if (!sinPreguntar) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const r = await rl.question('\nEscribe BORRAR para confirmar: ');
    rl.close();
    if (r.trim() !== 'BORRAR') {
      console.log('Cancelado. No se tocó nada.');
      return;
    }
  }

  /*
   * TRUNCATE ... CASCADE en una sola sentencia, no DELETE fila a fila.
   *
   * Con 200 trabajadores da igual; con los 5.000 que soporta el diseño, un
   * DELETE encadenado tarda minutos y llena el WAL. CASCADE se encarga del
   * orden de las claves foráneas, que es lo tedioso de acertar a mano.
   *
   * Va como superusuario del esquema (DIRECT_URL): RLS no aplica y se limpian
   * todos los tenants. Es lo correcto para una instalación de una sola
   * empresa, que es el caso hoy.
   */
  const tablas = [
    'bitacora',
    'alertas',
    'comentarios_documento',
    'documento_versiones',
    'documentos',
    'trabajadores',
    ...(borrarOrganizacion ? ['cargos', 'instalaciones'] : []),
    ...(borrarTipos ? ['tipos_documento'] : []),
  ];

  await db.$executeRawUnsafe(
    `TRUNCATE TABLE ${tablas.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );

  const despues = await inventario();
  console.log('\nListo. Estado actual:');
  console.log(`  ${despues.trabajadores} trabajadores · ${despues.documentos} documentos · ${despues.bitacora} registros de bitácora`);
  console.log(`  ${despues.usuarios} usuarios · ${despues.tipos} tipos de documento · ${despues.cargos} cargos · ${despues.instalaciones} instalaciones`);

  if (despues.tipos === 0) {
    console.log('\nNo quedan tipos de documento: sin ellos no se puede cargar nada.');
    console.log('Créalos desde Configuración, o ejecuta `npm run db:seed:prod` para recuperar el catálogo del rubro.');
  }

  console.log('\nLos archivos siguen en el almacén (MinIO/S3). Los registros que');
  console.log('los referenciaban ya no existen, así que quedan huérfanos y ocupando');
  console.log('espacio. Para vaciar también el bucket en desarrollo:');
  console.log('\n  docker exec -it eg-minio mc alias set local http://localhost:9000 enguardia enguardia123');
  console.log('  docker exec -it eg-minio mc rm --recursive --force local/enguardia-documentos');
  console.log('\nNo lo hace este script a propósito: en producción ese bucket puede');
  console.log('contener documentación laboral que hay que conservar por años.');
}

const inventario = async () => ({
  trabajadores: await db.trabajador.count(),
  documentos: await db.documento.count(),
  versiones: await db.documentoVersion.count(),
  alertas: await db.alerta.count(),
  comentarios: await db.comentarioDocumento.count(),
  bitacora: await db.bitacora.count(),
  usuarios: await db.usuario.count(),
  tipos: await db.tipoDocumento.count(),
  cargos: await db.cargo.count(),
  instalaciones: await db.instalacion.count(),
});

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
