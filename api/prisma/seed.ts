/**
 * Semillas de desarrollo.
 *
 * Corre como dueño del esquema (DIRECT_URL) porque debe escribir en todos los
 * tenants; la API nunca lo hace. Genera volumen real —200 trabajadores por
 * omisión, 5.000 si lo pides— porque los problemas de consulta aparecen con
 * datos, no con diez filas de ejemplo.
 *
 * SOLO se ejecuta si se invoca a mano: `npm run db:seed`.
 *
 * Antes estaba enganchado en el bloque `prisma.seed` de package.json, que
 * Prisma dispara solo tras `migrate dev` y `migrate reset`. Tocar el esquema
 * llenaba la base de 200 trabajadores inventados sin haberlo pedido. Ese
 * gancho se quitó: sembrar es una decisión, no un efecto secundario.
 *
 * Para una instalación real, usa `npm run db:seed:prod`, que crea catálogos y
 * un administrador, y ni un solo dato ficticio.
 */
import { PrismaClient, EstadoTrabajador } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { sembrarGuardiaCore } from './guardia-core.seed';

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const N = Number(process.env.SEED_TRABAJADORES ?? 200);

const dia = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const uno = <T>(a: T[], i: number) => a[i % a.length];

const PERMISOS = [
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
  // ─── Guardia Core ──────────────────────────────────────────────────────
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

const INSTALACIONES = [
  ['Torre Costanera', 'Cencosud S.A.', 'Providencia', '24/7'],
  ['Planta Maipú', 'Industrias Vergara', 'Maipú', '24/7'],
  ['Mall Plaza Sur', 'Plaza S.A.', 'San Bernardo', 'Diurno'],
  ['Centro Logístico Pudahuel', 'Transrapid Ltda.', 'Pudahuel', '24/7'],
  ['Edificio Corporativo Las Condes', 'Grupo Andes', 'Las Condes', 'Diurno'],
  ['Condominio Chicureo', 'Adm. Piedra Roja', 'Colina', 'Nocturno'],
];

const CARGOS: [string, string, boolean, number][] = [
  ['Guardia de seguridad', 'Operaciones', true, 620000],
  ['Supervisor de turno', 'Operaciones', true, 890000],
  ['Jefe de instalación', 'Operaciones', true, 1150000],
  ['Operador CCTV', 'Monitoreo', true, 720000],
  ['Nochero', 'Operaciones', false, 560000],
  ['Analista RR.HH.', 'Administración', false, 980000],
];

const TIPOS: [string, string, string, boolean, boolean, number[]][] = [
  ['anexo', 'Anexo de contrato', 'Contractual', false, false, [15]],
  ['finiquito', 'Finiquito', 'Contractual', false, false, [7]],
  ['reentrena', 'Curso de reentrenamiento', 'Capacitación', true, true, [30, 15, 7]],
  ['antecedentes', 'Certificado de antecedentes', 'Legal', true, true, [15, 7, 1]],
  ['salud', 'Certificado de salud', 'Previsional', true, false, [20, 7]],
  ['mutual', 'Inducción mutual', 'Prevención', true, false, [15]],
  ['licencia', 'Licencia médica', 'Salud', true, false, [3, 1]],
  ['psico', 'Examen psicológico', 'Acreditación', true, true, [30, 15]],

  // ─── Pronexo (ver seed-produccion.ts para el detalle de cada uno) ───────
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

const NOMBRES = ['Rodrigo', 'Marcela', 'Héctor', 'Camila', 'Jonathan', 'Ivonne', 'Patricio', 'Daniela', 'Cristian', 'Fernanda', 'Sebastián', 'Paulina', 'Álvaro', 'Katherine', 'Nelson', 'Andrea'];
const APELLIDOS = ['Cáceres Muñoz', 'Antimil Painé', 'Villalobos Rojas', 'Ortega Sepúlveda', 'Pizarro Leiva', 'Salgado Fuentes', 'Nahuelcura Vera', 'Riquelme Cortés', 'Bustos Aravena', 'Ulloa Miranda', 'Carrasco Díaz', 'Vergara Soto', 'Mena Contreras', 'Espinoza Lagos', 'Quiroz Bravo', 'Tapia Henríquez'];
const AFPS = ['Habitat', 'Provida', 'Cuprum', 'Modelo', 'PlanVital', 'Capital'];
const SALUDS = ['Fonasa B', 'Fonasa C', 'Fonasa D', 'Colmena', 'Cruz Blanca', 'Banmédica'];

/** Dígito verificador chileno: el seed no genera RUT inválidos. */
function dv(numero: number): string {
  let suma = 0, mult = 2;
  for (const c of String(numero).split('').reverse()) {
    suma += Number(c) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

/** Reparto de vencimientos que produce todos los estados posibles del panel. */
const OFFSETS = [-41, -9, -2, 0, 1, 4, 6, 11, 17, 23, 29, 38, 64, 120, 210, 340];

async function main() {
  console.log(`Sembrando ENGUARDIA con ${N} trabajadores…`);

  const tenant = await db.tenant.upsert({
    where: { rut: '77.412.905-7' },
    update: {},
    create: { nombre: 'ENGUARDIA SPA', rut: '77.412.905-7' },
  });

  for (const [clave, grupo, nombre] of PERMISOS) {
    await db.permiso.upsert({ where: { clave }, update: {}, create: { clave, grupo, nombre } });
  }
  const permisos = await db.permiso.findMany();

  const roles: Record<string, string> = {};
  for (const [nombre, claves] of Object.entries(MATRIZ)) {
    const rol = await db.rol.upsert({
      where: { tenantId_nombre: { tenantId: tenant.id, nombre } },
      update: {},
      create: { tenantId: tenant.id, nombre, sistema: nombre === 'Administrador' },
    });
    roles[nombre] = rol.id;
    await db.rolPermiso.createMany({
      data: permisos.filter((p) => claves.includes(p.clave)).map((p) => ({ rolId: rol.id, permisoId: p.id })),
      skipDuplicates: true,
    });
  }

  // Misma contraseña para todas las cuentas de demostración.
  const passwordHash = await hash('Enguardia2026');
  const CUENTAS: [string, string, string][] = [
    ['Ana Rojas', 'admin@ejemplo.cl', 'Administrador'],
    ['Paula Vera', 'rrhh@ejemplo.cl', 'Recursos Humanos'],
    ['Hugo Silva', 'supervisor@ejemplo.cl', 'Supervisor'],
    ['Auditoría Externa', 'consulta@ejemplo.cl', 'Consulta'],
  ];
  const usuarios = [];
  for (const [nombre, email, rol] of CUENTAS) {
    usuarios.push(
      await db.usuario.upsert({
        where: { tenantId_email: { tenantId: tenant.id, email } },
        update: {},
        create: { tenantId: tenant.id, nombre, email, passwordHash, rolId: roles[rol] },
      }),
    );
  }

  const instalaciones = [];
  for (const [nombre, cliente, comuna, turnos] of INSTALACIONES) {
    instalaciones.push(
      await db.instalacion.upsert({
        where: { tenantId_nombre: { tenantId: tenant.id, nombre } },
        update: {},
        create: { tenantId: tenant.id, nombre, cliente, comuna, turnos, direccion: `${comuna} s/n` },
      }),
    );
  }

  const cargos = [];
  for (const [nombre, familia, os10, renta] of CARGOS) {
    cargos.push(
      await db.cargo.upsert({
        where: { tenantId_nombre: { tenantId: tenant.id, nombre } },
        update: {},
        create: { tenantId: tenant.id, nombre, familia, requiereOs10: os10, rentaBase: renta, tiposObligatorios: os10 ? ['os10', 'contrato', 'antecedentes'] : ['contrato'] },
      }),
    );
  }

  const tipos = [];
  for (const [clave, nombre, categoria, vence, critico, alerta] of TIPOS) {
    tipos.push(
      await db.tipoDocumento.upsert({
        where: { tenantId_clave: { tenantId: tenant.id, clave } },
        update: {},
        create: { tenantId: tenant.id, clave, nombre, categoria, requiereVencimiento: vence, critico, diasAlerta: alerta },
      }),
    );
  }

  await sembrarGuardiaCore(db);

  // ─── Trabajadores y documentos ───────────────────────────────────────────
  const yaHay = await db.trabajador.count({ where: { tenantId: tenant.id } });
  if (yaHay >= N) {
    console.log(`Ya existen ${yaHay} trabajadores; no se vuelve a sembrar.`);
    return;
  }

  for (let i = yaHay; i < N; i++) {
    const numero = 12_000_000 + i * 137;
    const cargo = uno(cargos, i);
    const inst = uno(instalaciones, i);
    const trabajador = await db.trabajador.create({
      data: {
        tenantId: tenant.id,
        rut: `${numero}-${dv(numero)}`,
        nombres: uno(NOMBRES, i),
        apellidos: uno(APELLIDOS, i * 7 + 3),
        fechaNacimiento: new Date(1970 + (i % 30), i % 12, 1 + (i % 27)),
        email: `trabajador${i}@ejemplo.cl`,
        telefono: `+5695${String(1000000 + i * 13).slice(0, 7)}`,
        comuna: inst.comuna,
        direccion: `Los Aromos ${1000 + i}`,
        afp: uno(AFPS, i),
        salud: uno(SALUDS, i),
        banco: 'BancoEstado',
        tipoCuenta: 'Cuenta RUT',
        cuentaBancaria: String(numero),
        cargoId: cargo.id,
        instalacionId: inst.id,
        fechaIngreso: dia(-(120 + (i * 29) % 1800)),
        estado: i % 37 === 0 ? EstadoTrabajador.FINIQUITADO : i % 23 === 0 ? EstadoTrabajador.LICENCIA : EstadoTrabajador.ACTIVO,
      },
    });

    // Entre 5 y 9 documentos por persona, con vencimientos repartidos.
    const cuantos = 5 + (i % 5);
    for (let j = 0; j < cuantos; j++) {
      const tipo = uno(tipos, i * 3 + j);
      const off = OFFSETS[(i * 5 + j * 3) % OFFSETS.length];
      const vencimiento = tipo.requiereVencimiento ? dia(off) : null;
      const responsable = uno(usuarios, i + j);

      const doc = await db.documento.create({
        data: {
          tenantId: tenant.id,
          trabajadorId: trabajador.id,
          tipoDocumentoId: tipo.id,
          nombre: `${tipo.nombre} — ${trabajador.nombres} ${trabajador.apellidos.split(' ')[0]}`,
          fechaEmision: dia(-(60 + ((i * 13 + j * 29) % 400))),
          fechaVencimiento: vencimiento,
          responsableId: responsable.id,
          favorito: (i + j) % 29 === 0,
        },
      });

      // Una versión inicial. No hay archivo real en MinIO: la clave apunta a
      // un objeto que no existe, lo cual es correcto para probar listados y
      // alertas. Para probar descargas, sube un archivo desde la aplicación.
      await db.documentoVersion.create({
        data: {
          documentoId: doc.id,
          version: 1,
          storageKey: `${tenant.id}/${trabajador.id}/${doc.id}/v1`,
          mime: 'application/pdf',
          tamanoBytes: 120_000 + i,
          hashSha256: `seed-${doc.id}`,
          nota: 'Carga inicial (semilla)',
          subidoPorId: responsable.id,
        },
      });

      if (vencimiento) {
        await db.alerta.createMany({
          data: tipo.diasAlerta.map((d) => {
            const f = new Date(vencimiento);
            f.setDate(f.getDate() - d);
            return { tenantId: tenant.id, documentoId: doc.id, diasAntes: d, fechaObjetivo: f };
          }),
          skipDuplicates: true,
        });
      }
    }

    if ((i + 1) % 50 === 0) console.log(`  ${i + 1}/${N} trabajadores`);
  }

  const docs = await db.documento.count({ where: { tenantId: tenant.id } });
  console.log(`Listo: ${N} trabajadores, ${docs} documentos.`);
  console.log('Cuentas: admin@ejemplo.cl · rrhh@ejemplo.cl · supervisor@ejemplo.cl · consulta@ejemplo.cl');
  console.log('Contraseña de todas: Enguardia2026');
}

main().finally(() => db.$disconnect());
