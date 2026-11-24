import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { diaAvisoLicencia, terminoLicencia } from '../../../packages/domain/feriados';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { rutValido } from '../../../packages/domain/rut';
import { S3StorageAdapter } from '../documentos/infrastructure/s3-storage.adapter';
import { AvisarLicenciasUseCase } from '../alertas/application/avisar-licencias.use-case';

const ejecutar = promisify(execFile);
const LECTOR = path.join(path.resolve(__dirname, '../../../..'), 'tools', 'leer-licencia.py'); // dist/src/modules/licencias → api/
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD');
const pdfSchema = z.object({ base64: z.string().min(10).max(14_000_000), nombre: z.string().max(200) });
const crearSchema = pdfSchema.extend({
  // Sin trabajadorId: persona fuera de Nexus, solo para el aviso (no se crea trabajador ni documento en ficha).
  trabajadorId: z.string().uuid().optional().nullable(),
  externo: z.object({ rut: z.string().refine(rutValido, 'RUT inválido'), nombre: z.string().trim().min(3).max(120) }).optional().nullable(),
  avisarAId: z.string().uuid(), folio: z.string().trim().max(40).optional().nullable(),
  emision: fecha, inicio: fecha, dias: z.coerce.number().int().min(1).max(366),
});
const d = (s: string) => new Date(s + 'T00:00:00Z');
const iso = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);

const pdfDe = (dto: { base64: string; nombre: string }) => {
  const buf = Buffer.from(dto.base64, 'base64');
  if (!dto.nombre.toLowerCase().endsWith('.pdf') || !buf.subarray(0, 1024).includes('%PDF'))
    throw new BadRequestException({ code: 'formato_no_admitido', detail: 'La licencia debe ser un PDF.' });
  return buf;
};

/**
 * Licencias médicas: se sube el PDF, se leen emisión, inicio y días (término = inicio + días − 1),
 * queda como documento «licencia» del trabajador y se programa UN correo al usuario elegido el
 * último día hábil antes del término (AvisarLicenciasUseCase). Dato de salud: permiso doc.sensible.
 */
@Controller('v1/licencias')
@UseGuards(PermisosGuard)
export class LicenciasController {
  constructor(private readonly prisma: PrismaService, private readonly s3: S3StorageAdapter, private readonly avisos: AvisarLicenciasUseCase) {}

  @Get()
  @Requiere(PERMISOS.DOC_SENSIBLE)
  async listar() {
    const [licencias, usuarios] = await this.prisma.enTenant((tx) => Promise.all([
      tx.$queryRaw<any[]>`
        SELECT l.id, l.folio, l."fechaEmision", l."fechaInicio", l.dias, l."fechaTermino", l."fechaAviso", l."avisoEstado", l."avisadoAt",
               l."documentoId", (l."documentoId" IS NOT NULL OR l."storageKey" IS NOT NULL) AS "tienePdf", l."trabajadorId", COALESCE(t.nombres || ' ' || t.apellidos, l.nombre) AS trabajador, COALESCE(t.rut, l.rut) AS rut, i.nombre AS instalacion,
               l."avisarAId", u.nombre AS "avisarA", u.email AS "avisarAEmail"
          FROM licencias_medicas l LEFT JOIN trabajadores t ON t.id = l."trabajadorId"
          LEFT JOIN instalaciones i ON i.id = t."instalacionId" LEFT JOIN usuarios u ON u.id = l."avisarAId"
         WHERE l."deletedAt" IS NULL ORDER BY l."fechaTermino" DESC LIMIT 1000`,
      tx.usuario.findMany({ where: { activo: true, deletedAt: null }, select: { id: true, nombre: true, email: true }, orderBy: { nombre: 'asc' } }),
    ]));
    return {
      usuarios,
      licencias: licencias.map((l) => ({ ...l, fechaEmision: iso(l.fechaEmision), fechaInicio: iso(l.fechaInicio), fechaTermino: iso(l.fechaTermino), fechaAviso: iso(l.fechaAviso) })),
    };
  }

  /** Lee el PDF (sin guardar nada) y busca al trabajador por RUT. */
  @Post('leer')
  @Requiere(PERMISOS.DOC_SENSIBLE)
  async leer(@Body(new ZodPipe(pdfSchema)) dto: z.infer<typeof pdfSchema>) {
    const buf = pdfDe(dto);
    const dir = await mkdtemp(path.join(tmpdir(), 'eg-lic-'));
    let lectura: any;
    try {
      const archivo = path.join(dir, 'licencia.pdf');
      await writeFile(archivo, buf);
      lectura = JSON.parse((await ejecutar('python', ['-P', LECTOR, archivo], { timeout: 60_000 })).stdout);
    } catch (e: any) {
      lectura = { error: 'No se pudo leer el PDF. Ingresa las fechas a mano.' };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    const trabajador = lectura.rut
      ? await this.prisma.enTenant((tx) => tx.trabajador.findFirst({ where: { rut: lectura.rut, deletedAt: null }, select: { id: true, nombres: true, apellidos: true, rut: true } }))
      : null;
    return { ...lectura, trabajador, aviso: lectura.termino ? diaAvisoLicencia(lectura.termino) : null };
  }

  @Post()
  @Requiere(PERMISOS.DOC_SENSIBLE)
  async crear(@Body(new ZodPipe(crearSchema)) dto: z.infer<typeof crearSchema>) {
    const buf = pdfDe(dto);
    const { tenantId, usuarioId } = contextoActual();
    const termino = terminoLicencia(dto.inicio, dto.dias);
    const aviso = diaAvisoLicencia(termino);
    const hash = createHash('sha256').update(buf).digest('hex');
    const folio = dto.folio?.trim() || null;

    const r = await this.prisma.enTenant(async (tx) => {
      const [w, avisar, tipo] = await Promise.all([
        dto.trabajadorId ? tx.trabajador.findFirst({ where: { id: dto.trabajadorId, deletedAt: null } }) : null,
        tx.usuario.findFirst({ where: { id: dto.avisarAId, activo: true, deletedAt: null } }),
        tx.tipoDocumento.findFirst({ where: { clave: 'licencia' } }),
      ]);
      if (dto.trabajadorId && !w) throw new NotFoundException({ code: 'trabajador_no_existe', detail: 'El trabajador no existe.' });
      if (!w && !dto.externo) throw new BadRequestException({ code: 'sin_persona', detail: 'Elige el trabajador o ingresa nombre y RUT para un aviso sin ficha.' });
      if (!avisar) throw new BadRequestException({ code: 'usuario_invalido', detail: 'Elige un usuario activo para el aviso.' });
      if (!tipo) throw new BadRequestException({ code: 'tipo_no_existe', detail: 'Falta el tipo de documento «licencia» en el catálogo.' });
      if (folio && (await tx.licenciaMedica.count({ where: { folio, deletedAt: null } })))
        throw new BadRequestException({ code: 'folio_duplicado', detail: `La licencia folio ${folio} ya está registrada.` });

      if (!w) { // fuera de Nexus: el PDF se guarda aparte, sin ficha ni estado
        const id = randomUUID(), storageKey = `${tenantId}/licencias/${id}.pdf`;
        await this.s3.guardar(storageKey, buf, 'application/pdf');
        await tx.licenciaMedica.create({ data: { id, tenantId, rut: dto.externo!.rut, nombre: dto.externo!.nombre, storageKey, folio, fechaEmision: d(dto.emision),
          fechaInicio: d(dto.inicio), dias: dto.dias, fechaTermino: d(termino), avisarAId: avisar.id, fechaAviso: d(aviso), creadoPorId: usuarioId } });
        return { id, termino, aviso };
      }
      const docId = randomUUID();
      const key = `${tenantId}/${w.id}/${docId}/v1`;
      await this.s3.guardar(key, buf, 'application/pdf');
      await tx.documento.create({ data: { id: docId, tenantId, trabajadorId: w.id, tipoDocumentoId: tipo.id, nombre: `Licencia médica${folio ? ' ' + folio : ''}`,
        fechaEmision: d(dto.emision), fechaVencimiento: d(termino), responsableId: avisar.id, metadatos: { origen: 'licencias', folio, inicio: dto.inicio, dias: dto.dias } } });
      await tx.documentoVersion.create({ data: { documentoId: docId, version: 1, storageKey: key, mime: 'application/pdf', tamanoBytes: buf.length,
        hashSha256: hash, nota: dto.nombre.slice(0, 200), subidoPorId: usuarioId } });
      const l = await tx.licenciaMedica.create({ data: { tenantId, trabajadorId: w.id, documentoId: docId, folio, fechaEmision: d(dto.emision),
        fechaInicio: d(dto.inicio), dias: dto.dias, fechaTermino: d(termino), avisarAId: avisar.id, fechaAviso: d(aviso), creadoPorId: usuarioId } });
      return { id: l.id, termino, aviso };
    });
    await this.avisos.sincronizarEstados(tenantId); // pasa a «Licencia médica» si está en curso
    return r;
  }

  /** Cambia a quién llega el aviso. Si ya se envió, no se reenvía. */
  @Patch(':id')
  @Requiere(PERMISOS.DOC_SENSIBLE)
  async cambiarAviso(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ avisarAId: z.string().uuid() }))) dto: { avisarAId: string }) {
    await this.prisma.enTenant(async (tx) => {
      if (!(await tx.usuario.count({ where: { id: dto.avisarAId, activo: true, deletedAt: null } })))
        throw new BadRequestException({ code: 'usuario_invalido', detail: 'Elige un usuario activo para el aviso.' });
      const n = await tx.licenciaMedica.updateMany({ where: { id, deletedAt: null }, data: { avisarAId: dto.avisarAId } });
      if (!n.count) throw new NotFoundException({ code: 'no_existe', detail: 'La licencia no existe.' });
    });
    return { ok: true };
  }

  @Get(':id/descargar')
  @Requiere(PERMISOS.DOC_SENSIBLE)
  async descargar(@Param('id', ParseUUIDPipe) id: string) {
    const v = await this.prisma.enTenant(async (tx) => {
      const l = await tx.licenciaMedica.findFirst({ where: { id, deletedAt: null } });
      if (l?.storageKey) return { storageKey: l.storageKey };
      return l?.documentoId ? tx.documentoVersion.findFirst({ where: { documentoId: l.documentoId }, orderBy: { version: 'desc' } }) : null;
    });
    if (!v) throw new NotFoundException({ code: 'sin_archivo', detail: 'La licencia no tiene archivo.' });
    return { url: await this.s3.urlDeDescarga(v.storageKey, 'Licencia médica.pdf') };
  }

  @Delete(':id')
  @Requiere(PERMISOS.DOC_ELIMINAR)
  async eliminar(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.enTenant(async (tx) => {
      const l = await tx.licenciaMedica.findFirst({ where: { id, deletedAt: null } });
      if (!l) throw new NotFoundException({ code: 'no_existe', detail: 'La licencia no existe.' });
      const ahora = new Date();
      await tx.licenciaMedica.update({ where: { id }, data: { deletedAt: ahora, avisoEstado: l.avisoEstado === 'PENDIENTE' ? 'DESCARTADO' : l.avisoEstado } });
      if (l.documentoId) await tx.documento.update({ where: { id: l.documentoId }, data: { deletedAt: ahora } });
    });
    await this.avisos.sincronizarEstados(contextoActual().tenantId);
    return { ok: true };
  }
}
