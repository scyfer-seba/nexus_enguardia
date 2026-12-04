/**
 * Carga la carpeta descargada de UN trabajador (una subcarpeta por documento) a la ficha que
 * corresponde. Pensado para repetirse con cada trabajador nuevo.
 *
 *   npx tsx --env-file=.env prisma/importar-trabajador.ts "<carpeta>" --rut 12345678-5             # simulación
 *   npx tsx --env-file=.env prisma/importar-trabajador.ts "<carpeta>" --rut 12345678-5 --aplicar   # escribe
 *   ... --fechas fechas.json     fechas por tipo (ver abajo)
 *
 * - Cada subcarpeta se asigna a un tipo por su nombre (REGLAS). Una carpeta sin regla frena todo.
 * - Tipos periódicos (asistencia, liquidación, Previred): la subcarpeta debe traer el mes
 *   («Registro de asistencia ABR. 2026»). Cada período es su propio documento; varios archivos
 *   del mismo período son versiones.
 * - Los demás tipos: un documento por tipo del trabajador; los archivos son versiones.
 * - Idempotente: un archivo ya cargado en el documento (mismo hash) se omite.
 * - Fechas: sin `--fechas`, un tipo que exige vencimiento NO se carga y queda en el informe.
 *   fechas.json = { "os10": { "fechaEmision": "2023-07-14", "fechaVencimiento": "2026-07-14" } }
 *   (un tipo con fecha `null` en fechaVencimiento se carga sin vencimiento a propósito).
 * - Solo PDF/JPG/PNG; el resto queda como omitido. No modifica datos del trabajador.
 */
import { PrismaClient } from '@prisma/client';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const RAIZ = process.argv[2];
const RUT = arg('--rut')?.replace(/\./g, '').toUpperCase();
const APLICAR = process.argv.includes('--aplicar');
const FECHAS: Record<string, { fechaEmision?: string | null; fechaVencimiento?: string | null }> =
  arg('--fechas') ? JSON.parse(fs.readFileSync(arg('--fechas')!, 'utf8')) : {};
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@ejemplo.cl';
if (!RAIZ || !RUT) throw new Error('Uso: importar-trabajador.ts "<carpeta>" --rut 12345678-9 [--fechas f.json] [--aplicar]');

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const s3 = new S3Client({ region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT, forcePathStyle: true });
const BUCKET = process.env.S3_BUCKET!;

const sinTilde = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
const MES_LARGO: Record<string, string> = { ENERO: 'ENE', FEBRERO: 'FEB', MARZO: 'MAR', ABRIL: 'ABR', MAYO: 'MAY', JUNIO: 'JUN', JULIO: 'JUL', AGOSTO: 'AGO', SEPTIEMBRE: 'SEP', SETIEMBRE: 'SEP', OCTUBRE: 'OCT', NOVIEMBRE: 'NOV', DICIEMBRE: 'DIC' };

/** Nombre de subcarpeta → clave de tipo. Agregar aquí cuando aparezca una carpeta nueva. */
const REGLAS: [RegExp, string][] = [
  [/^anexo de vinculaci/, 'anexo_vinculacion'],
  [/^capacitaci.n de inducci/, 'emergencia'],
  [/^certificado curso os10/, 'os10'],
  [/^contrato de trabajo/, 'contrato'],
  [/^c.dula de identidad/, 'carnet'],
  [/matriz iper/, 'iper'],
  [/protocolo minsal/, 'minsal'],
  [/^ex.menes ocupacionales/, 'examenes'],
  [/^registro de asistencia/, 'asistencia'],
  [/^liquidaci/, 'liquidacion'],
  [/previred|certificado de pago de cotizaciones/, 'previred'],
  [/entrega de epp/, 'epp'],
  [/entrega de riohs/, 'riohs'],
  [/entrega irl/, 'irl'],
  [/procedimiento de trabajo seguro/, 'pts'],
  [/^finiquito del trabajador/, 'finiquito'],
  [/dictamen\s+1315/, 'dictamen_1315'],
  [/^anexo de traslado/, 'anexo_traslado'],
  [/^licencia de conducir/, 'licencia_conducir'],
  [/manipulaci.n de alimentos/, 'manip_alimentos'],
  [/manejo extintores/, 'extintores'],
  [/^charla de seguridad/, 'charla_acceso'],
  [/^anexo de contrato/, 'anexo'],
  [/plan de gesti.n del riesgo/, 'pgrd'],
  [/programa de trabajo en prevenci/, 'ptpr'],
];
const claveDe = (carpeta: string) => REGLAS.find(([re]) => re.test(sinTilde(carpeta).toLowerCase()))?.[1];

/** «ABR. 2026», «abril 2026» o «2026-04» dentro del nombre de la carpeta → '2026-04'. */
function periodoDe(carpeta: string): string | null {
  const s = sinTilde(carpeta).toUpperCase();
  const iso = s.match(/(\d{4})-(0[1-9]|1[0-2])/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const m = s.match(/\b(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|SETIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE|ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\.?\s*(?:DE\s+)?(\d{4})/);
  if (!m) return null;
  return `${m[2]}-${String(MESES.indexOf(MES_LARGO[m[1]] ?? m[1]) + 1).padStart(2, '0')}`;
}
const nombrePeriodo = (p: string) => `${MESES[Number(p.slice(5)) - 1]}. ${p.slice(0, 4)}`;

function mimeDe(b: Buffer) {
  if (b.subarray(0, 1024).includes('%PDF')) return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 4 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  return null;
}
/** Fecha de creación interna del PDF: el orden cronológico real (el mtime es el de la descarga). */
const fechaPdf = (b: Buffer) => b.toString('latin1').match(/\/CreationDate\s*\(D:(\d{14})/)?.[1] ?? '';

interface Archivo { buf: Buffer; mime: string; sha: string; md5: string; orden: string; nombre: string }

async function main() {
  const admin = await db.usuario.findFirst({ where: { email: ADMIN_EMAIL } });
  if (!admin) throw new Error('Usuario administrador no encontrado');
  const tenantId = admin.tenantId;
  const enTenant = <T>(fn: (tx: PrismaClient) => Promise<T>) =>
    db.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`; return fn(tx as PrismaClient); }, { maxWait: 15_000, timeout: 180_000 });

  const trabajador = await enTenant((tx) => tx.trabajador.findFirst({ where: { tenantId, rut: RUT, deletedAt: null } }));
  if (!trabajador) throw new Error(`No hay un trabajador con RUT ${RUT} en la plataforma. Créalo primero.`);
  const tipos = new Map((await enTenant((tx) => tx.tipoDocumento.findMany({ where: { tenantId } }))).map((t) => [t.clave, t]));
  console.log(`Trabajador: ${trabajador.nombres} ${trabajador.apellidos} (${RUT}) · ${APLICAR ? 'APLICANDO' : 'SIMULACIÓN'}\n`);

  // ── Plan: carpeta → tipo → grupos (un documento por período o por tipo) ──────────────────
  type Grupo = { clave: string; periodo: string | null; archivos: Archivo[]; carpetas: string[] };
  const grupos = new Map<string, Grupo>();
  const omitidos: { archivo: string; motivo: string }[] = [];
  for (const carpeta of fs.readdirSync(RAIZ, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const clave = claveDe(carpeta);
    if (!clave) throw new Error(`Carpeta sin tipo asignado: «${carpeta}». Agrega una regla en REGLAS.`);
    const tipo = tipos.get(clave);
    if (!tipo) throw new Error(`El tipo «${clave}» (carpeta «${carpeta}») no existe en el catálogo.`);
    const periodo = tipo.periodico ? periodoDe(carpeta) : null;
    if (tipo.periodico && !periodo) throw new Error(`La carpeta «${carpeta}» es de un tipo mensual y no trae el período (ej. «ABR. 2026»).`);
    const llave = `${clave}|${periodo ?? ''}`;
    const g = grupos.get(llave) ?? { clave, periodo, archivos: [], carpetas: [] };
    g.carpetas.push(carpeta);
    for (const f of fs.readdirSync(path.join(RAIZ, carpeta)).sort()) {
      const buf0 = fs.readFileSync(path.join(RAIZ, carpeta, f));
      const mime = mimeDe(buf0);
      if (!mime) { omitidos.push({ archivo: `${carpeta}/${f}`, motivo: 'Formato no admitido (solo PDF/JPG/PNG)' }); continue; }
      const buf = mime === 'application/pdf' ? buf0.subarray(buf0.indexOf('%PDF')) : buf0;
      const mtime = Math.floor(fs.statSync(path.join(RAIZ, carpeta, f)).mtimeMs);
      g.archivos.push({
        buf, mime, nombre: `${carpeta}/${f}`,
        sha: createHash('sha256').update(buf).digest('hex'), md5: createHash('md5').update(buf).digest('hex'),
        orden: (fechaPdf(buf) || '0') + String(mtime).padStart(15, '0') + f,
      });
    }
    grupos.set(llave, g);
  }

  const informe: Record<string, unknown>[] = [];
  const sinFecha: string[] = [];
  for (const g of [...grupos.values()].sort((a, b) => a.clave.localeCompare(b.clave) || (a.periodo ?? '').localeCompare(b.periodo ?? ''))) {
    const tipo = tipos.get(g.clave)!;
    g.archivos.sort((a, b) => a.orden.localeCompare(b.orden));
    const nombre = g.periodo ? `${tipo.nombre} · ${nombrePeriodo(g.periodo)}` : tipo.nombre;
    const fechas = FECHAS[g.clave];
    const exigeFecha = tipo.requiereVencimiento && !tipo.vencimientoOpcional;
    const faltaFecha = exigeFecha && !(fechas && 'fechaVencimiento' in fechas);
    if (faltaFecha) sinFecha.push(`${tipo.nombre} (${g.clave})`);

    const resultado = await enTenant(async (tx) => {
      let doc = await tx.documento.findFirst({
        where: g.periodo
          ? { trabajadorId: trabajador.id, tipoDocumentoId: tipo.id, deletedAt: null, metadatos: { path: ['periodo'], equals: g.periodo } }
          : { trabajadorId: trabajador.id, tipoDocumentoId: tipo.id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      });
      const vistos = new Set(doc ? (await tx.documentoVersion.findMany({ where: { documentoId: doc.id }, select: { hashSha256: true } })).map((v) => v.hashSha256) : []);
      const nuevos = g.archivos.filter((a) => !vistos.has(a.sha) && !vistos.has(a.md5));
      const fila = { documento: nombre, archivos: g.archivos.length, repetidos: g.archivos.length - nuevos.length, nuevos: nuevos.length, estado: doc ? 'existente' : 'nuevo' };
      if (!APLICAR || faltaFecha || !nuevos.length) return { ...fila, accion: faltaFecha ? 'NO CARGADO (falta fecha)' : nuevos.length ? 'cargaría' : 'sin cambios' };

      if (!doc) {
        const fecha = fechas?.fechaVencimiento ? new Date(fechas.fechaVencimiento) : null;
        // Tipos de revisión (prevención): la fecha es de revisión, no vence ni programa correos.
        const vence = tipo.esRevision ? null : fecha;
        doc = await tx.documento.create({
          data: {
            id: randomUUID(), tenantId, trabajadorId: trabajador.id, tipoDocumentoId: tipo.id, nombre,
            fechaEmision: fechas?.fechaEmision ? new Date(fechas.fechaEmision) : null, fechaVencimiento: vence,
            fechaRevision: tipo.esRevision ? fecha : null,
            responsableId: admin.id, metadatos: { origen: 'carga-carpeta', ...(g.periodo ? { periodo: g.periodo } : {}) },
          },
        });
        if (vence) {
          await tx.alerta.createMany({
            data: tipo.diasAlerta.map((d) => ({ tenantId, documentoId: doc!.id, diasAntes: d, fechaObjetivo: new Date(vence.getTime() - d * 86_400_000) })),
            skipDuplicates: true,
          });
        }
      }
      let n = (await tx.documentoVersion.aggregate({ where: { documentoId: doc.id }, _max: { version: true } }))._max.version ?? 0;
      for (const a of nuevos) {
        n++;
        const key = `${tenantId}/${trabajador.id}/${doc.id}/v${n}`;
        await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: a.buf, ContentType: a.mime }));
        await tx.documentoVersion.create({
          data: { documentoId: doc.id, version: n, storageKey: key, mime: a.mime, tamanoBytes: a.buf.length, hashSha256: a.sha, nota: `Carga desde carpeta (${a.nombre.split('/')[0]})`, subidoPorId: admin.id },
        });
      }
      return { ...fila, accion: 'CARGADO' };
    });
    informe.push(resultado);
  }
  console.table(informe);
  if (sinFecha.length) {
    console.log('\nPENDIENTES DE FECHA (exigen vencimiento y no vino en --fechas; no se cargaron):\n  - ' + sinFecha.join('\n  - '));
  }
  if (omitidos.length) console.table(omitidos);
  if (!APLICAR) console.log('\nSIMULACIÓN: no se escribió nada. Repite con --aplicar.');
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => db.$disconnect());
