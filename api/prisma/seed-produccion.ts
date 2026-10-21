/**
 * Semillas de PRODUCCIÓN.
 *
 * Diferencia esencial con `seed.ts`: aquí no hay trabajadores inventados, ni
 * documentos, ni contraseñas conocidas. Solo lo que el sistema necesita para
 * arrancar vacío: permisos, roles y los tipos de documento del rubro.
 *
 * El primer administrador se crea con una contraseña generada al azar que se
 * imprime UNA vez en la consola del despliegue. No queda en el repositorio, ni
 * en el historial de git, ni en un archivo .env.
 *
 * Uso:
 *   ADMIN_EMAIL=rrhh@ejemplo.cl EMPRESA_RUT=77.412.905-7 npx tsx prisma/seed-produccion.ts
 *
 * Es idempotente: correrlo dos veces no duplica nada ni reescribe la
 * contraseña del administrador existente.
 */
import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { normalizarRut } from '../packages/domain/rut';
import { sembrarGuardiaCore } from './guardia-core.seed';

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

const EMPRESA_NOMBRE = process.env.EMPRESA_NOMBRE ?? 'ENGUARDIA SPA';
const EMPRESA_RUT = process.env.EMPRESA_RUT;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_NOMBRE = process.env.ADMIN_NOMBRE ?? 'Administrador';

/** Catálogo global de permisos. Es el mismo que evalúa `PermisosGuard`. */
const PERMISOS: [string, string, string][] = [
  ['personal.ver', 'Personal', 'Ver trabajadores'],
  ['personal.crear', 'Personal', 'Crear y editar'],
  ['personal.eliminar', 'Personal', 'Desvincular'],
  ['personal.bancario', 'Personal', 'Ver datos bancarios'],
  ['doc.ver', 'Documentos', 'Ver documentos'],
  ['doc.subir', 'Documentos', 'Cargar y versionar'],
  ['doc.descargar', 'Documentos', 'Descargar archivos'],
  ['doc.eliminar', 'Documentos', 'Eliminar'],
  ['adm.usuarios', 'Administración', 'Gestionar usuarios'],
  ['adm.roles', 'Administración', 'Editar roles'],
  ['adm.config', 'Administración', 'Configuración'],
  ['adm.bitacora', 'Administración', 'Ver bitácora'],
  ['sgi.ver', 'Sistema de gestión', 'Ver documentos del SGI'],
  ['sgi.crear', 'Sistema de gestión', 'Crear y editar documentos del SGI'],
  ['sgi.aprobar', 'Sistema de gestión', 'Aprobar documentos del SGI'],
  ['sgi.publicar', 'Sistema de gestión', 'Poner en vigencia'],
  ['sgi.obsoletizar', 'Sistema de gestión', 'Declarar obsoleto'],
  ['audit.ver', 'Auditorías', 'Ver auditorías'],
  ['audit.crear', 'Auditorías', 'Crear auditorías'],
  ['audit.requisitos', 'Auditorías', 'Gestionar requisitos'],
  ['audit.cerrar', 'Auditorías', 'Cerrar auditorías'],
  ['gen.ver', 'Generador', 'Ver plantillas y documentos generados'],
  ['gen.generar', 'Generador', 'Generar documentos'],
  ['gen.emitir', 'Generador', 'Emitir documentos'],
  ['reporte.ver', 'Reportes', 'Ver reportes'],
  ['reporte.exportar', 'Reportes', 'Exportar reportes'],
  ['liq.ver', 'Liquidaciones', 'Ver liquidaciones'],
  ['liq.crear', 'Liquidaciones', 'Crear lotes y cargar archivos'],
  ['liq.eliminar', 'Liquidaciones', 'Eliminar archivos y lotes'],
  ['pronexo.ver', 'Pronexo', 'Ver pendientes y alertas'],
  ['pronexo.editar', 'Pronexo', 'Marcar estado de carga'],
  ['pronexo.exportar', 'Pronexo', 'Exportar reporte'],
];

const MATRIZ: Record<string, string[]> = {
  Administrador: PERMISOS.map((p) => p[0]),
  'Recursos Humanos': [
    'personal.ver', 'personal.crear', 'personal.eliminar', 'personal.bancario',
    'doc.ver', 'doc.subir', 'doc.descargar', 'adm.bitacora',
    'sgi.ver', 'sgi.crear', 'audit.ver', 'audit.crear', 'audit.requisitos',
    'gen.ver', 'gen.generar', 'reporte.ver', 'reporte.exportar',
    'liq.ver', 'liq.crear', 'liq.eliminar',
    'pronexo.ver', 'pronexo.editar', 'pronexo.exportar',
  ],
  Supervisor: [
    'personal.ver', 'doc.ver', 'doc.subir', 'doc.descargar',
    'sgi.ver', 'audit.ver', 'gen.ver', 'reporte.ver',
    'pronexo.ver', 'pronexo.editar',
  ],
  Consulta: ['personal.ver', 'doc.ver', 'sgi.ver', 'audit.ver', 'reporte.ver', 'liq.ver', 'pronexo.ver'],
};

const DESCRIPCIONES: Record<string, string> = {
  Administrador: 'Control total del sistema y la configuración',
  'Recursos Humanos': 'Gestiona personal, contratos y documentos',
  Supervisor: 'Ve y carga documentos de su instalación',
  Consulta: 'Solo lectura, sin descarga de archivos',
};

/**
 * Tipos de documento del rubro de seguridad privada en Chile.
 *
 * Son un punto de partida razonable, no una verdad: la empresa los edita
 * desde Configuración. Lo que NO se puede cambiar después es la `clave`,
 * porque es lo que referencian `cargos.tiposObligatorios` y los informes.
 */
const TIPOS: [string, string, string, boolean, boolean, number[]][] = [
  ['anexo', 'Anexo de contrato', 'Contractual', false, false, [15]],
  ['finiquito', 'Finiquito', 'Contractual', false, false, [7]],
  ['reentrena', 'Curso de reentrenamiento', 'Capacitación', true, true, [30, 15, 7]],
  ['antecedentes', 'Certificado de antecedentes', 'Legal', true, true, [15, 7, 1]],
  ['salud', 'Certificado de salud', 'Previsional', true, false, [20, 7]],
  ['mutual', 'Inducción mutual', 'Prevención', true, false, [15]],
  ['licencia', 'Licencia médica', 'Salud', true, false, [3, 1]],
  ['psico', 'Examen psicológico', 'Acreditación', true, true, [30, 15]],

  // ─── Documentación de cumplimiento ───────────────────────────────────────
  // Categorías 'RRHH' / 'Prevención de Riesgos': el reporte exportable agrupa por esos nombres.
  ['previred', 'Certificado de Pago de Cotizaciones (Previred)', 'RRHH', false, false, [7]],
  ['liquidacion', 'Liquidación de sueldo mensual firmada', 'RRHH', false, false, [7]],
  ['asistencia', 'Registro de asistencia', 'RRHH', false, false, [7]],
  ['anexo_vinculacion', 'Anexo de vinculación', 'RRHH', false, false, [15]],
  ['os10', 'Certificado Curso OS10', 'RRHH', true, true, [60, 30, 15]],
  ['contrato', 'Contrato de trabajo', 'RRHH', false, false, [30]],
  ['carnet', 'Cédula de identidad o documento de identificación', 'RRHH', true, false, [30]],
  ['iper', 'Difusión de Matriz IPER', 'Prevención de Riesgos', false, false, [15]],
  ['examenes', 'Exámenes Ocupacionales', 'Prevención de Riesgos', true, false, [30, 15]],
  ['minsal', 'Difusión informativos de Protocolo MINSAL', 'Prevención de Riesgos', false, false, [15]],
  ['extintores', 'Registro capacitación uso y manejo Extintores', 'Prevención de Riesgos', false, false, [15]],
  ['emergencia', 'Capacitación plan de emergencia PF', 'Prevención de Riesgos', false, false, [15]],
  ['epp', 'Registro de entrega de EPP', 'Prevención de Riesgos', false, false, [15]],
  ['riohs', 'Registro de entrega de RIOHS', 'Prevención de Riesgos', false, false, [15]],
  ['irl', 'Registro de entrega IRL', 'Prevención de Riesgos', false, false, [15]],
  ['pts', 'Registro de entrega Procedimiento de Trabajo Seguro', 'Prevención de Riesgos', false, false, [15]],
];

async function main() {
  if (!EMPRESA_RUT || !ADMIN_EMAIL) {
    console.error(
      'Faltan variables obligatorias.\n\n' +
      '  EMPRESA_RUT   RUT de la empresa (ej. 77.412.905-7)\n' +
      '  ADMIN_EMAIL   correo del primer administrador\n\n' +
      'Opcionales: EMPRESA_NOMBRE, ADMIN_NOMBRE',
    );
    process.exit(1);
  }

  // Se valida el RUT antes de escribir nada: un tenant con RUT inválido es un
  // problema que aparece meses después, en el primer informe legal.
  let rut: string;
  try {
    rut = normalizarRut(EMPRESA_RUT);
  } catch (e: any) {
    console.error(`El RUT de la empresa no es válido: ${e.message}`);
    process.exit(1);
  }

  console.log(`Preparando ${EMPRESA_NOMBRE} (${rut})…`);

  const tenant = await db.tenant.upsert({
    where: { rut },
    update: {},
    create: { nombre: EMPRESA_NOMBRE, rut },
  });

  for (const [clave, grupo, nombre] of PERMISOS) {
    await db.permiso.upsert({ where: { clave }, update: { grupo, nombre }, create: { clave, grupo, nombre } });
  }
  const permisos = await db.permiso.findMany();

  const roles: Record<string, string> = {};
  for (const [nombre, claves] of Object.entries(MATRIZ)) {
    const rol = await db.rol.upsert({
      where: { tenantId_nombre: { tenantId: tenant.id, nombre } },
      update: {},
      create: {
        tenantId: tenant.id,
        nombre,
        descripcion: DESCRIPCIONES[nombre],
        sistema: nombre === 'Administrador',
      },
    });
    roles[nombre] = rol.id;
    await db.rolPermiso.createMany({
      data: permisos.filter((p) => claves.includes(p.clave)).map((p) => ({ rolId: rol.id, permisoId: p.id })),
      skipDuplicates: true,
    });
  }

  for (const [clave, nombre, categoria, vence, critico, alerta] of TIPOS) {
    await db.tipoDocumento.upsert({
      where: { tenantId_clave: { tenantId: tenant.id, clave } },
      update: {},
      create: {
        tenantId: tenant.id, clave, nombre, categoria,
        requiereVencimiento: vence, critico, diasAlerta: alerta,
      },
    });
  }

  await sembrarGuardiaCore(db);

  // ─── Primer administrador ────────────────────────────────────────────────
  const email = ADMIN_EMAIL.toLowerCase().trim();
  const existente = await db.usuario.findFirst({ where: { tenantId: tenant.id, email } });

  if (existente) {
    console.log(`\nEl usuario ${email} ya existe; no se toca su contraseña.`);
  } else {
    // 18 bytes en base64url: suficiente entropía para una credencial de un
    // solo uso, y todavía copiable a mano si hace falta.
    const password = randomBytes(18).toString('base64url');
    await db.usuario.create({
      data: {
        tenantId: tenant.id,
        nombre: ADMIN_NOMBRE,
        email,
        rolId: roles.Administrador,
        passwordHash: await hash(password),
      },
    });

    console.log('\n' + '─'.repeat(64));
    console.log('  PRIMER ACCESO — esta contraseña no se vuelve a mostrar');
    console.log('─'.repeat(64));
    console.log(`  Correo:      ${email}`);
    console.log(`  Contraseña:  ${password}`);
    console.log('─'.repeat(64));
    console.log('  Cámbiala en cuanto entres. No la guardes en el repositorio.');
    console.log('─'.repeat(64) + '\n');
  }

  const [nCargos, nInst, nTrab] = await Promise.all([
    db.cargo.count({ where: { tenantId: tenant.id } }),
    db.instalacion.count({ where: { tenantId: tenant.id } }),
    db.trabajador.count({ where: { tenantId: tenant.id } }),
  ]);

  console.log('Catálogos listos:');
  console.log(`  ${PERMISOS.length} permisos · ${Object.keys(MATRIZ).length} roles · ${TIPOS.length} tipos de documento`);
  console.log(`  ${nInst} instalaciones · ${nCargos} cargos · ${nTrab} trabajadores`);
  console.log('\nLos cargos e instalaciones se crean desde la aplicación: son datos');
  console.log('de la empresa, no del sistema, y nadie los conoce mejor que RR.HH.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
