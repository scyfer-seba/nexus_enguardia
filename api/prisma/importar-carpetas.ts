/**
 * Sincroniza trabajadores y documentos con la carpeta `Pronexo_Trabajadores`
 * (Activos/ e Inactivos/, una carpeta por trabajador, una subcarpeta por
 * documento, varios archivos = versiones). Herramienta de una sola vez.
 *
 *   npx tsx --env-file=.env prisma/importar-lista-pronexo.ts <carpeta>            # simulación
 *   npx tsx --env-file=.env prisma/importar-lista-pronexo.ts <carpeta> --aplicar  # escribe
 *
 * Idempotente: un archivo ya cargado en el documento (mismo hash) se omite.
 * Escribe directo en base + MinIO con las mismas convenciones que
 * RegistrarDocumento/CargarVersion; deja UN solo registro en bitácora.
 */
import { PrismaClient } from '@prisma/client';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import AdmZip from 'adm-zip';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = process.argv[2];
const APLICAR = process.argv.includes('--aplicar');
const EMPRESA_RUT = '77775503-K';
const ADMIN_EMAIL = 'admin@ejemplo.cl';
if (!RAIZ) throw new Error('Falta la carpeta de origen.');

const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const s3 = new S3Client({ region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT, forcePathStyle: true });
const BUCKET = process.env.S3_BUCKET!;
const NOTA = 'Carga masiva (14-10-2026)';

const sinTilde = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const limpio = (s: string) => s.replace(/\s+/g, ' ').trim();
const MESES: Record<string, string> = { ENE: '01', FEB: '02', MAR: '03', ABR: '04', MAY: '05', JUN: '06', JUL: '07', AGO: '08', SEP: '09', OCT: '10', NOV: '11', DIC: '12' };

function dv(cuerpo: string) {
  let s = 0, m = 2;
  for (const c of cuerpo.split('').reverse()) { s += Number(c) * m; m = m === 7 ? 2 : m + 1; }
  const r = 11 - (s % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

/** carpeta → clave de tipo. Las 4 últimas no existían en el catálogo y se crean. */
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
  [/entrega de epp/, 'epp'],
  [/entrega de riohs/, 'riohs'],
  [/entrega irl/, 'irl'],
  [/procedimiento de trabajo seguro/, 'pts'],
  [/^finiquito del trabajador/, 'finiquito'],
  [/dictamen\s+1315/, 'dictamen_1315'],
  [/^anexo de traslado/, 'anexo_traslado'],
  [/^licencia de conducir/, 'licencia_conducir'],
  [/manipulaci.n de alimentos/, 'manip_alimentos'],
];
const TIPOS_NUEVOS: Record<string, { categoria: string }> = {
  dictamen_1315: { categoria: 'Contractual' },
  anexo_traslado: { categoria: 'Contractual' },
  licencia_conducir: { categoria: 'Personal' },
  manip_alimentos: { categoria: 'Capacitación' },
};
const claveDe = (carpeta: string) => REGLAS.find(([re]) => re.test(sinTilde(carpeta).toLowerCase()))?.[1];

function mimeDe(b: Buffer) {
  if (b.subarray(0, 1024).includes('%PDF')) return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  return null;
}
/** Fecha de creación interna del PDF: único orden cronológico real (el mtime es de la extracción). */
function fechaPdf(b: Buffer) {
  const m = b.toString('latin1').match(/\/CreationDate\s*\(D:(\d{14})/);
  return m ? m[1] : '';
}

interface Archivo { buf: Buffer; mime: string; md5: string; orden: string; origen: string }
interface Omitido { trabajador: string; archivo: string; motivo: string }

function leerArchivos(dir: string, rutCuerpoDv: string, trabajador: string, omitidos: Omitido[]): Archivo[] {
  const out: Archivo[] = [];
  const agregar = (buf: Buffer, nombre: string, mtime: number) => {
    const mime = mimeDe(buf);
    if (mime === 'application/pdf') buf = buf.subarray(buf.indexOf('%PDF'));
    if (!mime) return omitidos.push({ trabajador, archivo: nombre, motivo: 'Formato no admitido (solo PDF/JPG/PNG)' });
    out.push({ buf, mime, md5: createHash('md5').update(buf).digest('hex'), orden: (fechaPdf(buf) || '0') + String(mtime).padStart(15, '0') + nombre, origen: nombre });
  };
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    const mtime = Math.floor(fs.statSync(p).mtimeMs);
    if (/\.zip$/i.test(f)) {
      for (const e of new AdmZip(p).getEntries().filter((x) => !x.isDirectory)) {
        const dueño = e.entryName.match(/^(\d{6,8}-[\dkK])_/)?.[1]?.toUpperCase();
        if (dueño && dueño !== rutCuerpoDv) {
          omitidos.push({ trabajador, archivo: `${f} › ${e.entryName}`, motivo: `Pertenece a otro RUT (${dueño})` });
          continue;
        }
        agregar(e.getData(), `${f} › ${e.entryName}`, mtime);
      }
    } else agregar(fs.readFileSync(p), f, mtime);
  }
  return out.sort((a, b) => a.orden.localeCompare(b.orden));
}

async function main() {
  const tenant = await db.tenant.findFirst({ where: { rut: EMPRESA_RUT } });
  if (!tenant) throw new Error('Tenant no encontrado');
  const admin = await db.usuario.findFirst({ where: { tenantId: tenant.id, email: ADMIN_EMAIL } });
  if (!admin) throw new Error('Usuario administrador no encontrado');
  const hoy = new Date(); hoy.setUTCHours(0, 0, 0, 0);

  // ── Origen ──────────────────────────────────────────────────────────────
  type W = { estadoCarpeta: 'ACTIVO' | 'FINIQUITADO'; dir: string; rut: string; nombres: string; apellidos: string };
  const lista: W[] = [];
  for (const [sub, estado] of [['Activos', 'ACTIVO'], ['Inactivos', 'FINIQUITADO']] as const) {
    for (const f of fs.readdirSync(path.join(RAIZ, sub))) {
      const m = f.match(/^([0-9.]+-[0-9kK])_(.*?)_(.*?)_?$/);
      if (!m) throw new Error('Carpeta con formato inesperado: ' + f);
      const [cuerpo, d] = m[1].replace(/\./g, '').toUpperCase().split('-');
      if (dv(cuerpo) !== d) throw new Error('RUT con dígito verificador inválido: ' + f);
      lista.push({ estadoCarpeta: estado, dir: path.join(RAIZ, sub, f), rut: `${cuerpo}-${d}`, apellidos: limpio(m[2]).toUpperCase(), nombres: limpio(m[3]).toUpperCase() });
    }
  }
  if (new Set(lista.map((w) => w.rut)).size !== lista.length) throw new Error('RUT repetidos en la lista');

  // ── Catálogo ────────────────────────────────────────────────────────────
  const tipos = new Map((await db.tipoDocumento.findMany({ where: { tenantId: tenant.id } })).map((t) => [t.clave, t]));
  const cargo = await db.cargo.findFirst({ where: { tenantId: tenant.id, nombre: 'Guardia de Seguridad' } });
  if (!cargo) throw new Error('Cargo "Guardia de Seguridad" no existe');
  const existentes = new Map((await db.trabajador.findMany({ where: { tenantId: tenant.id, deletedAt: null } })).map((t) => [t.rut.toUpperCase(), t]));

  // ── Resumen / simulación ────────────────────────────────────────────────
  const nuevos = lista.filter((w) => !existentes.has(w.rut));
  const aFiniquitar = lista.filter((w) => w.estadoCarpeta === 'FINIQUITADO' && existentes.get(w.rut) && existentes.get(w.rut)!.estado !== 'FINIQUITADO');
  const aReactivar = lista.filter((w) => w.estadoCarpeta === 'ACTIVO' && existentes.get(w.rut)?.estado === 'FINIQUITADO');
  const fueraDeLista = [...existentes.values()].filter((t) => !lista.some((w) => w.rut === t.rut.toUpperCase()) && t.estado !== 'FINIQUITADO');
  const nombresDistintos = lista.filter((w) => { const e = existentes.get(w.rut); return e && sinTilde(`${e.apellidos} ${e.nombres}`).toUpperCase() !== sinTilde(`${w.apellidos} ${w.nombres}`); });
  console.log(`Lista: ${lista.length} (${lista.filter((w) => w.estadoCarpeta === 'ACTIVO').length} activos, ${lista.filter((w) => w.estadoCarpeta === 'FINIQUITADO').length} inactivos)`);
  console.log(`Existentes en base: ${existentes.size} · nuevos a crear: ${nuevos.length} · a desvincular: ${aFiniquitar.length} · a reactivar: ${aReactivar.length} · en base y fuera de la lista (se desvinculan): ${fueraDeLista.length}`);
  console.log(`Nombres que difieren (no se tocan): ${nombresDistintos.length}`, nombresDistintos.slice(0, 5).map((w) => `${w.rut} ${w.apellidos} / ${existentes.get(w.rut)!.apellidos}`));

  const sinTipo = new Set<string>();
  const porClave: Record<string, { docs: number; archivos: number }> = {};
  for (const w of lista) {
    for (const c of fs.readdirSync(w.dir)) {
      const k = claveDe(c);
      if (!k) { sinTipo.add(c); continue; }
      porClave[k] ??= { docs: 0, archivos: 0 };
      porClave[k].docs++;
      porClave[k].archivos += fs.readdirSync(path.join(w.dir, c)).length;
    }
  }
  if (sinTipo.size) throw new Error('Carpetas sin tipo asignado: ' + [...sinTipo].join(' | '));
  console.table(porClave);
  const faltan = Object.keys(porClave).filter((k) => !tipos.has(k) && !TIPOS_NUEVOS[k]);
  if (faltan.length) throw new Error('Tipos inexistentes en el catálogo del tenant: ' + faltan.join(', '));
  console.log('Tipos nuevos a crear:', Object.keys(TIPOS_NUEVOS).filter((k) => !tipos.has(k) && porClave[k]));

  if (!APLICAR) { console.log('\nSIMULACIÓN: no se escribió nada. Repite con --aplicar.'); return; }

  // ── Escritura ───────────────────────────────────────────────────────────
  const nombreCarpeta: Record<string, string> = {};
  for (const w of lista) for (const c of fs.readdirSync(w.dir)) { const k = claveDe(c)!; if (TIPOS_NUEVOS[k]) nombreCarpeta[k] = limpio(c); }
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
    for (const [clave, def] of Object.entries(TIPOS_NUEVOS)) {
      if (tipos.has(clave) || !porClave[clave]) continue;
      const t = await tx.tipoDocumento.create({
        data: { tenantId: tenant.id, clave, nombre: nombreCarpeta[clave], categoria: def.categoria, requiereVencimiento: false, obligatorio: false },
      });
      tipos.set(clave, t);
    }
  });

  // Limpia las casillas mensuales de asistencia creadas por una corrida anterior.
  {
    const mensuales = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
      const docs = await tx.documento.findMany({
        where: { tenantId: tenant.id, tipo: { clave: 'asistencia' }, nombre: { not: 'Registro de asistencia' }, metadatos: { path: ['origen'], equals: 'carga-masiva' } },
        select: { id: true, versiones: { select: { storageKey: true } } },
      });
      for (let i = 0; i < docs.length; i += 500) await tx.documento.deleteMany({ where: { id: { in: docs.slice(i, i + 500).map((d) => d.id) } } });
      return docs.flatMap((d) => d.versiones.map((v) => v.storageKey));
    }, { timeout: 120_000 });
    for (const Key of mensuales) await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key }));
    console.log(`Asistencias mensuales anteriores eliminadas: ${mensuales.length} archivos`);
  }

  const omitidos: Omitido[] = [];
  const fallas: string[] = [];
  const cont = { trabajadoresNuevos: 0, docsNuevos: 0, versionesNuevas: 0, versionesRepetidas: 0 };

  for (const w of lista) {
    try {
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
        let t = existentes.get(w.rut);
        if (!t) {
          t = await tx.trabajador.create({
            data: {
              tenantId: tenant.id, rut: w.rut, nombres: w.nombres, apellidos: w.apellidos, cargoId: cargo.id,
              fechaIngreso: hoy, estado: w.estadoCarpeta, creadoPorId: admin.id,
              observaciones: 'Creado en carga masiva (14-10-2026): fecha de ingreso e instalación por completar.',
            },
          });
          cont.trabajadoresNuevos++;
        } else if (sinTilde(`${t.apellidos} ${t.nombres}`).toUpperCase() !== sinTilde(`${w.apellidos} ${w.nombres}`)) {
          console.log(`  nombre: ${t.apellidos} / ${t.nombres}  →  ${w.apellidos} / ${w.nombres}`);
          t = await tx.trabajador.update({ where: { id: t.id }, data: { apellidos: w.apellidos, nombres: w.nombres } });
        }
        if (existentes.has(w.rut) && w.estadoCarpeta === 'FINIQUITADO' && t.estado !== 'FINIQUITADO') {
          t = await tx.trabajador.update({ where: { id: t.id }, data: { estado: 'FINIQUITADO' } });
        } else if (w.estadoCarpeta === 'ACTIVO' && t.estado === 'FINIQUITADO') {
          t = await tx.trabajador.update({ where: { id: t.id }, data: { estado: 'ACTIVO', fechaTermino: null } });
        }

        // Un documento por carpeta, salvo la asistencia: UNA sola casilla
        // "Registro de asistencia" y cada mes es una versión con su período en la nota.
        type Grupo = { tipo: (typeof tipos extends Map<string, infer V> ? V : never); nombre: string; archivos: (Archivo & { nota: string; periodo: string })[] };
        const grupos = new Map<string, Grupo>();
        for (const carpeta of fs.readdirSync(w.dir).sort()) {
          const clave = claveDe(carpeta)!;
          const tipo = tipos.get(clave)!;
          const esAsistencia = clave === 'asistencia';
          const mes = esAsistencia ? sinTilde(carpeta).match(/(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\.? (\d{4})/i) : null;
          if (esAsistencia && !mes) throw new Error('Asistencia sin período: ' + carpeta);
          const nombre = esAsistencia ? 'Registro de asistencia' : TIPOS_NUEVOS[clave] ? nombreCarpeta[clave] : tipo.nombre;
          const g = grupos.get(nombre) ?? { tipo, nombre, archivos: [] };
          const periodo = mes ? `${mes[2]}-${MESES[mes[1].toUpperCase()]}` : '';
          const nota = mes ? `Período ${mes[1].toUpperCase()}. ${mes[2]}` : NOTA;
          for (const a of leerArchivos(path.join(w.dir, carpeta), w.rut, `${w.apellidos} ${w.nombres}`, omitidos)) g.archivos.push({ ...a, nota, periodo });
          grupos.set(nombre, g);
        }

        for (const { tipo, nombre, archivos } of grupos.values()) {
          if (!archivos.length) continue;
          archivos.sort((a, b) => a.periodo.localeCompare(b.periodo) || a.orden.localeCompare(b.orden));
          let doc = await tx.documento.findFirst({ where: { trabajadorId: t.id, tipoDocumentoId: tipo.id, nombre, deletedAt: null } });
          if (!doc) {
            doc = await tx.documento.create({
              data: { id: randomUUID(), tenantId: tenant.id, trabajadorId: t.id, tipoDocumentoId: tipo.id, nombre, responsableId: admin.id, metadatos: { origen: 'carga-masiva' } },
            });
            cont.docsNuevos++;
          }
          // Mismo archivo en el mismo período = repetido; en otro período = otra versión.
          const periodoDe = (nota: string | null) => { const m = nota?.match(/Período (\w{3})\. (\d{4})/); return m ? `${m[2]}-${MESES[m[1]]}` : ''; };
          const vistos = new Set((await tx.documentoVersion.findMany({ where: { documentoId: doc.id }, select: { hashSha256: true, nota: true } })).map((v) => `${v.hashSha256}|${periodoDe(v.nota)}`));
          let n = (await tx.documentoVersion.aggregate({ where: { documentoId: doc.id }, _max: { version: true } }))._max.version ?? 0;
          for (const a of archivos) {
            const llave = `${a.md5}|${a.periodo}`;
            if (vistos.has(llave)) { cont.versionesRepetidas++; continue; }
            vistos.add(llave);
            n++;
            const clave = `${tenant.id}/${t.id}/${doc.id}/v${n}`;
            await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: clave, Body: a.buf, ContentType: a.mime }));
            await tx.documentoVersion.create({
              data: { documentoId: doc.id, version: n, storageKey: clave, mime: a.mime, tamanoBytes: a.buf.length, hashSha256: a.md5, nota: a.nota, subidoPorId: admin.id },
            });
            cont.versionesNuevas++;
          }
        }
      }, { maxWait: 15_000, timeout: 180_000 });
    } catch (e) {
      fallas.push(`${w.rut} ${w.apellidos}: ${(e as Error).message.split('\n').pop()}`);
    }
  }

  // Quien figura en base y no está en la lista queda desvinculado.
  const fuera = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
    const r = await tx.trabajador.updateMany({
      where: { tenantId: tenant.id, deletedAt: null, estado: { not: 'FINIQUITADO' }, rut: { notIn: lista.map((w) => w.rut) } },
      data: { estado: 'FINIQUITADO' },
    });
    await tx.$executeRaw`INSERT INTO bitacora (id, "tenantId", "usuarioId", accion, entidad, "datosDespues")
      VALUES (${randomUUID()}::uuid, ${tenant.id}::uuid, ${admin.id}::uuid, 'IMPORT /v1/pronexo/lista', 'trabajador',
      ${JSON.stringify({ ...cont, desvinculadosFueraDeLista: r.count, omitidos: omitidos.length, fallas: fallas.length })}::jsonb)`;
    return r.count;
  });

  console.log('\n=== RESULTADO ===');
  console.log({ ...cont, desvinculadosFueraDeLista: fuera, omitidos: omitidos.length, fallas: fallas.length });
  if (omitidos.length) console.table(omitidos);
  if (fallas.length) console.log('FALLAS:\n' + fallas.join('\n'));
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
