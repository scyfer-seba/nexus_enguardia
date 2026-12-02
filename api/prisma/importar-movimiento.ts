/**
 * Carga el «movimiento» de una instalación: una carpeta por instalación, una subcarpeta por trabajador
 * y, dentro, un archivo por documento cuyo NOMBRE empieza con la sigla del tipo (CDI, EPP, EXT…).
 *
 *   MOVIMIENTO/LOMAS/ISAAC GAETE/CDI ISAAC.pdf, EPP ISAAC.pdf, ...
 *
 *   npx tsx --env-file=.env prisma/importar-movimiento.ts "<MOVIMIENTO>"                      # simulación
 *   npx tsx --env-file=.env prisma/importar-movimiento.ts "<MOVIMIENTO>" --fechas f.json --aplicar
 *
 * - Carpeta → instalación en INSTALACIONES; el trabajador se busca entre los de ESA instalación por nombre
 *   (tolera una letra de diferencia: YOHANA≈JOHANA). Si no hay uno único, se informa y se omite.
 * - Sigla → tipo en SIGLAS. Una sigla nueva frena todo: crea el tipo (solicitado por la instalación) y agrégala.
 * - Cada tipo es un documento por trabajador; los archivos nuevos (hash distinto) son versiones. Idempotente.
 * - Tipos que exigen vencimiento (hoy solo CDI, vigencia 6 meses desde la charla) necesitan `--fechas`:
 *   { "12345678-5": { "charla_acceso": { "fechaEmision": "2026-10-30", "fechaVencimiento": "2027-04-30" } } }
 *   Sin fecha NO se cargan y quedan en el informe.
 */
import { PrismaClient } from '@prisma/client';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const RAIZ = process.argv[2];
const APLICAR = process.argv.includes('--aplicar');
const FECHAS: Record<string, Record<string, { fechaEmision?: string; fechaVencimiento?: string }>> =
  arg('--fechas') ? JSON.parse(fs.readFileSync(arg('--fechas')!, 'utf8')) : {};
if (!RAIZ) throw new Error('Uso: importar-movimiento.ts "<carpeta MOVIMIENTO>" [--fechas f.json] [--aplicar]');

/** Carpeta de instalación → id de la instalación. Agregar aquí cada instalación nueva. */
const INSTALACIONES: Record<string, string> = {
  LOMAS: '576cf83f-7657-44cb-8980-da8396ecfbef', // Lomas del parque 2
  'LOMAS I_TALCA': 'd1f92e6b-828e-45c1-b6e9-c79862da1a47', // Lomas del parque 1
  'VIÑA ALAMEDA': 'd79e41fb-de38-449c-ba70-fb2409f0290b', // Viña Alameda (Villa Alegre)
  TENO: 'fbfdc3fa-b338-4959-a489-90a89de289f4', // Plaza Norte
};
/** Inicio del nombre del archivo → clave de tipo. */
const SIGLAS: [RegExp, string][] = [
  [/^cdi\b/, 'charla_acceso'], [/^epp\b/, 'epp'], [/^ext/, 'extintores'], [/^irl\b/, 'irl'],
  [/^minsal\b/, 'minsal'], [/^miper\b/, 'iper'], [/^pts\b/, 'pts'], [/^r?i?ohs\b/, 'riohs'],
  [/^pgrd\b/, 'pgrd'], [/^ptpr\b/, 'ptpr'],
];

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const s3 = new S3Client({ region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT, forcePathStyle: true });
const sinTilde = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const tokens = (s: string) => sinTilde(s).split(/[^a-zñ]+/).filter((t) => t.length >= 3);
function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

async function main() {
  const admin = await db.usuario.findFirstOrThrow({ where: { email: process.env.ADMIN_EMAIL ?? 'admin@ejemplo.cl' } });
  const tenantId = admin.tenantId;
  const enTenant = <T>(fn: (tx: PrismaClient) => Promise<T>) =>
    db.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`; return fn(tx as PrismaClient); }, { maxWait: 15_000, timeout: 300_000 });
  const tipos = new Map((await enTenant((tx) => tx.tipoDocumento.findMany({ where: { tenantId } }))).map((t) => [t.clave, t]));
  console.log(APLICAR ? 'APLICANDO\n' : 'SIMULACIÓN\n');

  const informe: Record<string, unknown>[] = [];
  const problemas: string[] = [];
  for (const carpetaInst of fs.readdirSync(RAIZ, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const instId = INSTALACIONES[carpetaInst.name.toUpperCase()];
    if (!instId) { problemas.push(`Carpeta de instalación sin regla: «${carpetaInst.name}» (agrégala en INSTALACIONES).`); continue; }
    const trabajadores = await enTenant((tx) => tx.trabajador.findMany({ where: { tenantId, instalacionId: instId, deletedAt: null } }));

    for (const carpetaT of fs.readdirSync(path.join(RAIZ, carpetaInst.name), { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const buscados = tokens(carpetaT.name);
      const candidatos = trabajadores.filter((w) => {
        const nombre = tokens(`${w.nombres} ${w.apellidos}`);
        return buscados.every((b) => nombre.some((n) => lev(b, n) <= 1));
      });
      if (candidatos.length !== 1) { problemas.push(`«${carpetaInst.name}/${carpetaT.name}»: ${candidatos.length ? 'más de un trabajador coincide' : 'no hay trabajador así en la instalación'}.`); continue; }
      const w = candidatos[0];

      for (const f of fs.readdirSync(path.join(RAIZ, carpetaInst.name, carpetaT.name)).sort()) {
        const clave = SIGLAS.find(([re]) => re.test(sinTilde(f)))?.[1];
        if (!clave) { problemas.push(`«${carpetaT.name}/${f}»: sigla desconocida (agrégala en SIGLAS).`); continue; }
        const tipo = tipos.get(clave);
        if (!tipo) { problemas.push(`El tipo «${clave}» no existe en el catálogo.`); continue; }
        const buf0 = fs.readFileSync(path.join(RAIZ, carpetaInst.name, carpetaT.name, f));
        if (!buf0.subarray(0, 1024).includes('%PDF')) { problemas.push(`«${carpetaT.name}/${f}»: no es un PDF.`); continue; }
        const buf = buf0.subarray(buf0.indexOf('%PDF'));
        const sha = createHash('sha256').update(buf).digest('hex');
        const fechas = FECHAS[w.rut]?.[clave];
        const exige = tipo.requiereVencimiento && !tipo.vencimientoOpcional;
        const nombreFila = `${w.nombres} ${w.apellidos}`;
        if (exige && !fechas?.fechaVencimiento) { informe.push({ trabajador: nombreFila, tipo: clave, archivo: f, accion: 'NO CARGADO (falta fecha)' }); continue; }

        const accion = await enTenant(async (tx) => {
          let doc = await tx.documento.findFirst({ where: { trabajadorId: w.id, tipoDocumentoId: tipo.id, deletedAt: null }, orderBy: { createdAt: 'asc' } });
          if (doc && (await tx.documentoVersion.count({ where: { documentoId: doc.id, hashSha256: sha } }))) return 'sin cambios (ya cargado)';
          if (!APLICAR) return doc ? 'cargaría como versión nueva' : 'crearía documento';
          const fecha = fechas?.fechaVencimiento ? new Date(fechas.fechaVencimiento) : null;
          // Tipos de revisión (prevención): la fecha es de revisión, no vence ni programa correos.
          const vence = tipo.esRevision ? null : fecha, revision = tipo.esRevision ? fecha : null;
          if (!doc) {
            doc = await tx.documento.create({ data: { id: randomUUID(), tenantId, trabajadorId: w.id, tipoDocumentoId: tipo.id, nombre: tipo.nombre,
              fechaEmision: fechas?.fechaEmision ? new Date(fechas.fechaEmision) : null, fechaVencimiento: vence, fechaRevision: revision, responsableId: admin.id, metadatos: { origen: 'movimiento' } } });
          } else if (fecha) {
            await tx.documento.update({ where: { id: doc.id }, data: { fechaEmision: fechas?.fechaEmision ? new Date(fechas.fechaEmision) : doc.fechaEmision, fechaVencimiento: vence, fechaRevision: revision } });
            await tx.alerta.deleteMany({ where: { documentoId: doc.id } });
          }
          if (vence) await tx.alerta.createMany({ data: tipo.diasAlerta.map((d) => ({ tenantId, documentoId: doc!.id, diasAntes: d, fechaObjetivo: new Date(vence.getTime() - d * 86_400_000) })), skipDuplicates: true });
          const n = ((await tx.documentoVersion.aggregate({ where: { documentoId: doc.id }, _max: { version: true } }))._max.version ?? 0) + 1;
          const key = `${tenantId}/${w.id}/${doc.id}/v${n}`;
          await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key, Body: buf, ContentType: 'application/pdf' }));
          await tx.documentoVersion.create({ data: { documentoId: doc.id, version: n, storageKey: key, mime: 'application/pdf', tamanoBytes: buf.length, hashSha256: sha, nota: `Movimiento (${f})`, subidoPorId: admin.id } });
          return `CARGADO v${n}`;
        });
        informe.push({ trabajador: nombreFila, tipo: clave, archivo: f, accion });
      }
    }
  }
  console.table(informe);
  if (problemas.length) console.log('\nREVISAR:\n  - ' + problemas.join('\n  - '));
  if (!APLICAR) console.log('\nSIMULACIÓN: no se escribió nada. Repite con --aplicar.');
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => db.$disconnect());
