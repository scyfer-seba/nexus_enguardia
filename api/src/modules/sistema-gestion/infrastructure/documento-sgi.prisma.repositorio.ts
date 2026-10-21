import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { DocumentoSgi } from '../domain/documento-sgi';
import type { DocumentoSgiRepositorio, FilaDocumentoSgi } from '../domain/puertos';
import type { ListarSgiDTO } from '../../../../packages/domain/sgi.schema';

/**
 * Única clase del módulo que sabe que existe PostgreSQL. Toda consulta pasa por
 * `enTenant`, así que RLS aplica aunque un WHERE se quede corto.
 */
@Injectable()
export class PrismaDocumentoSgiRepositorio implements DocumentoSgiRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async crear(doc: DocumentoSgi): Promise<void> {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant(async (tx) => {
      await tx.documentoSgi.create({
        data: {
          id: doc.id,
          tenantId,
          procesoId: doc.procesoId,
          codigo: doc.codigo,
          version: doc.version,
          titulo: doc.titulo,
          tipo: doc.tipo,
          estado: doc.estado,
          elaboradoPorId: doc.elaboradoPorId,
          cicloRevisionMeses: doc.cicloRevisionMeses,
          referenciaLegal: doc.referenciaLegal,
        },
      });
    });
  }

  async guardar(doc: DocumentoSgi): Promise<void> {
    await this.prisma.enTenant((tx) =>
      tx.documentoSgi.update({
        where: { id: doc.id },
        data: {
          titulo: doc.titulo,
          estado: doc.estado,
          version: doc.version,
          revisadoPorId: doc.revisadoPorId,
          aprobadoPorId: doc.aprobadoPorId,
          fechaAprobacion: doc.fechaAprobacion,
          fechaRevision: doc.fechaRevision,
          referenciaLegal: doc.referenciaLegal,
        },
      }),
    );
  }

  async porId(id: string): Promise<DocumentoSgi | null> {
    const row = await this.prisma.enTenant((tx) => tx.documentoSgi.findFirst({ where: { id } }));
    return row ? DocumentoSgi.desde(row) : null;
  }

  async detalle(id: string): Promise<FilaDocumentoSgi | null> {
    const [fila] = await this.listarCrudo({ id });
    return fila ?? null;
  }

  async listar(filtro: ListarSgiDTO): Promise<FilaDocumentoSgi[]> {
    return this.listarCrudo(filtro);
  }

  private async listarCrudo(f: Partial<ListarSgiDTO> & { id?: string }): Promise<FilaDocumentoSgi[]> {
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (f.id) where.push(Prisma.sql`d.id = ${f.id}::uuid`);
    if (f.procesoId) where.push(Prisma.sql`d."procesoId" = ${f.procesoId}::uuid`);
    if (f.estado) where.push(Prisma.sql`d.estado = ${f.estado}`);
    if (f.tipo) where.push(Prisma.sql`d.tipo = ${f.tipo}`);
    if (f.q) where.push(Prisma.sql`(d.titulo ILIKE ${'%' + f.q + '%'} OR d.codigo ILIKE ${'%' + f.q + '%'})`);

    const limite = f.id ? 1 : (f.limite ?? 100);

    const filas = await this.prisma.enTenant((tx) =>
      tx.$queryRaw<any[]>(Prisma.sql`
        SELECT d.id, d.codigo, d.version, d.titulo, d.tipo, d.estado,
               d."fechaAprobacion", d."fechaRevision", d."referenciaLegal",
               d."nombreArchivo", (d."objectKeyArchivo" IS NOT NULL) AS tiene_archivo,
               p.id AS p_id, p.codigo AS p_codigo, p.nombre AS p_nombre,
               ela.nombre AS elaborado_por, rev.nombre AS revisado_por, apr.nombre AS aprobado_por
          FROM documentos_sgi d
          JOIN procesos_sgi p ON p.id = d."procesoId"
          LEFT JOIN usuarios ela ON ela.id = d."elaboradoPorId"
          LEFT JOIN usuarios rev ON rev.id = d."revisadoPorId"
          LEFT JOIN usuarios apr ON apr.id = d."aprobadoPorId"
         WHERE ${Prisma.join(where, ' AND ')}
         ORDER BY d.codigo ASC, d.version ASC
         LIMIT ${limite}
      `),
    );

    return filas.map(
      (r): FilaDocumentoSgi => ({
        id: r.id,
        codigo: r.codigo,
        version: r.version,
        titulo: r.titulo,
        tipo: r.tipo,
        estado: r.estado,
        fechaAprobacion: r.fechaAprobacion,
        fechaRevision: r.fechaRevision,
        referenciaLegal: r.referenciaLegal,
        proceso: { id: r.p_id, codigo: r.p_codigo, nombre: r.p_nombre },
        elaboradoPor: r.elaborado_por,
        revisadoPor: r.revisado_por,
        aprobadoPor: r.aprobado_por,
        nombreArchivo: r.nombreArchivo ?? null,
        tieneArchivo: !!r.tiene_archivo,
      }),
    );
  }

  async siguienteCorrelativo(): Promise<number> {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.documentoSgi.findMany({ select: { codigo: true } });
      const max = Math.max(0, ...filas.map((f) => Number(f.codigo.match(/(\d+)$/)?.[1] ?? 0)));
      return max + 1;
    });
  }

  async porCodigo(codigo: string): Promise<boolean> {
    return this.prisma.enTenant(async (tx) => !!(await tx.documentoSgi.findFirst({ where: { codigo }, select: { id: true } })));
  }

  async eliminar(id: string): Promise<'ok' | 'en_auditoria'> {
    return this.prisma.enTenant(async (tx) => {
      if (await tx.requisitoAuditoriaDocumento.count({ where: { documentoSgiId: id } })) return 'en_auditoria';
      await tx.documentoSgi.delete({ where: { id } });
      return 'ok';
    });
  }

  async adjuntarArchivo(id: string, datos: { objectKey: string; nombre: string; mime: string }): Promise<void> {
    await this.prisma.enTenant((tx) =>
      tx.documentoSgi.update({
        where: { id },
        data: { objectKeyArchivo: datos.objectKey, nombreArchivo: datos.nombre, mimeArchivo: datos.mime },
      }),
    );
  }

  async archivoDe(id: string) {
    const r = await this.prisma.enTenant((tx) =>
      tx.documentoSgi.findFirst({
        where: { id },
        select: { objectKeyArchivo: true, nombreArchivo: true, mimeArchivo: true },
      }),
    );
    return r?.objectKeyArchivo
      ? { objectKey: r.objectKeyArchivo, nombre: r.nombreArchivo ?? 'archivo', mime: r.mimeArchivo ?? 'application/octet-stream' }
      : null;
  }

  async vigentes() {
    return this.prisma.enTenant((tx) =>
      tx.documentoSgi.findMany({
        where: { estado: 'VIGENTE' },
        select: { id: true, codigo: true, version: true, titulo: true },
        orderBy: { codigo: 'asc' },
      }),
    );
  }
}
