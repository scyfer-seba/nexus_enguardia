/**
 * Carga documentos MENSUALES (previred, liquidacion, asistencia) de un período desde una carpeta
 * donde cada archivo se llama por el RUT del trabajador: 12345678-9.pdf.
 *
 *   npx tsx --env-file=.env prisma/importar-mensual.ts "<carpeta>" previred 2026-10            # simulación
 *   npx tsx --env-file=.env prisma/importar-mensual.ts "<carpeta>" previred 2026-10 --aplicar
 *   ... --solo 11111111-1,22222222-2   (limita a esos RUT: para cargar solo lo revisado)
 *
 * Idempotente: si ya hay documento de ese trabajador, tipo y período, no lo toca.
 */
import { PrismaClient } from '@prisma/client';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [RAIZ, CLAVE, PERIODO] = process.argv.slice(2);
const APLICAR = process.argv.includes('--aplicar');
const i = process.argv.indexOf('--solo');
const SOLO = i > 0 ? new Set(process.argv[i + 1].toUpperCase().split(',')) : null;
if (!RAIZ || !CLAVE || !/^\d{4}-(0[1-9]|1[0-2])$/.test(PERIODO ?? '')) throw new Error('Uso: importar-mensual.ts "<carpeta>" <clave> AAAA-MM [--solo ruts] [--aplicar]');

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const s3 = new S3Client({ region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT, forcePathStyle: true });

async function main() {
  const admin = await db.usuario.findFirstOrThrow({ where: { email: process.env.ADMIN_EMAIL ?? 'admin@ejemplo.cl' } });
  const tenantId = admin.tenantId;
  const enTenant = <T>(fn: (tx: PrismaClient) => Promise<T>) =>
    db.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`; return fn(tx as PrismaClient); }, { maxWait: 15_000, timeout: 120_000 });
  const tipo = await enTenant((tx) => tx.tipoDocumento.findFirstOrThrow({ where: { tenantId, clave: CLAVE, periodico: true } as any }));
  const nombre = `${tipo.nombre} · ${MESES[Number(PERIODO.slice(5)) - 1]}. ${PERIODO.slice(0, 4)}`;
  const informe: Record<string, string>[] = [];

  for (const f of fs.readdirSync(RAIZ).filter((x) => /\.pdf$/i.test(x)).sort()) {
    const rut = f.replace(/\.pdf$/i, '').toUpperCase();
    if (SOLO && !SOLO.has(rut)) continue;
    const buf0 = fs.readFileSync(path.join(RAIZ, f));
    if (!buf0.subarray(0, 1024).includes('%PDF')) { informe.push({ rut, accion: 'NO es PDF' }); continue; }
    const buf = buf0.subarray(buf0.indexOf('%PDF'));
    const accion = await enTenant(async (tx) => {
      const w = await tx.trabajador.findFirst({ where: { tenantId, rut, deletedAt: null } });
      if (!w) return 'NO EXISTE el trabajador';
      const ya = await tx.documento.findFirst({ where: { trabajadorId: w.id, tipoDocumentoId: tipo.id, deletedAt: null, metadatos: { path: ['periodo'], equals: PERIODO } } });
      if (ya) return 'ya estaba cargado';
      if (!APLICAR) return 'cargaría';
      const doc = await tx.documento.create({ data: { id: randomUUID(), tenantId, trabajadorId: w.id, tipoDocumentoId: tipo.id, nombre,
        responsableId: admin.id, metadatos: { origen: 'carga-carpeta', periodo: PERIODO } } });
      const key = `${tenantId}/${w.id}/${doc.id}/v1`;
      await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key, Body: buf, ContentType: 'application/pdf' }));
      await tx.documentoVersion.create({ data: { documentoId: doc.id, version: 1, storageKey: key, mime: 'application/pdf', tamanoBytes: buf.length,
        hashSha256: createHash('sha256').update(buf).digest('hex'), nota: `Carga desde carpeta (${nombre.replace(' · ', ' - ')})`, subidoPorId: admin.id } });
      return 'CARGADO';
    });
    informe.push({ rut, accion });
  }
  const resumen: Record<string, number> = {};
  for (const r of informe) resumen[r.accion] = (resumen[r.accion] ?? 0) + 1;
  for (const r of informe) if (!['CARGADO', 'cargaría'].includes(r.accion)) console.log(`${r.rut}: ${r.accion}`);
  console.log(resumen, APLICAR ? '' : '\nSIMULACIÓN: repite con --aplicar.');
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => db.$disconnect());
