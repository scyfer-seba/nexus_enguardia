import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { PREFIJO_TIPO } from '../../../../packages/domain/sgi.schema';
import { contextoActual } from '../../../common/tenant/contexto';
import { DocumentoSgi } from '../domain/documento-sgi';
import type { DocumentoSgiRepositorio, FilaDocumentoSgi } from '../domain/puertos';
import type { EditarDocumentoSgiDTO, ListarSgiDTO } from '../../../../packages/domain/sgi.schema';

/**
 * Única clase del módulo que sabe que existe PostgreSQL. Toda consulta pasa por
 * `enTenant`, así que RLS aplica aunque un WHERE se quede corto.
 */
@Injectable()
export class PrismaDocumentoSgiRepositorio implements DocumentoSgiRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async crear(doc: DocumentoSgi, capitulo?: number): Promise<void> {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant(async (tx) => {
      await tx.documentoSgi.create({
        data: {
          id: doc.id,
          tenantId,
          procesoId: doc.procesoId,
          capitulo,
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

  async siguienteOficio(anio: number): Promise<number> {
    return this.prisma.enTenant(async (tx) => {
      const r = await tx.documentoSgi.aggregate({ where: { oficioAnio: anio }, _max: { oficioNumero: true } });
      return (r._max.oficioNumero ?? 0) + 1;
    });
  }

  async registrarFirma(doc: DocumentoSgi, o: { numero: number; anio: number; firmadoPorId: string }): Promise<void> {
    await this.prisma.enTenant((tx) =>
      tx.documentoSgi.update({
        where: { id: doc.id },
        data: {
          estado: doc.estado,
          revisadoPorId: doc.revisadoPorId,
          aprobadoPorId: doc.aprobadoPorId,
          fechaAprobacion: doc.fechaAprobacion,
          fechaRevision: doc.fechaRevision,
          oficioNumero: o.numero,
          oficioAnio: o.anio,
          firmadoEn: new Date(),
          firmadoPorId: o.firmadoPorId,
        },
      }),
    );
  }

  async revertirFirma(id: string): Promise<void> {
    await this.prisma.enTenant((tx) =>
      tx.documentoSgi.update({
        where: { id },
        data: {
          estado: 'PARA_FIRMA', aprobadoPorId: null, fechaAprobacion: null, fechaRevision: null,
          oficioNumero: null, oficioAnio: null, firmadoEn: null, firmadoPorId: null,
        },
      }),
    );
  }

  async editar(id: string, d: EditarDocumentoSgiDTO): Promise<'ok' | 'inexistente' | 'duplicado' | 'firmado'> {
    return this.prisma.enTenant(async (tx) => {
      const actual = await tx.documentoSgi.findFirst({ where: { id }, select: { codigo: true, tipo: true, procesoId: true, oficioNumero: true } });
      if (!actual) return 'inexistente';
      let codigo: string | undefined;
      if (d.tipo || d.area || d.correlativo) {
        const m = actual.codigo.match(/^([A-Z]+)-([A-Z0-9]+)-(d+)$/);
        const tipo = d.tipo ?? actual.tipo;
        const nuevo = DocumentoSgi.generarCodigo(tipo, d.area ?? m?.[2] ?? '', d.correlativo ?? Number(m?.[3] ?? 0));
        if (nuevo !== actual.codigo) {
          if (actual.oficioNumero != null) return 'firmado';
          if (await tx.documentoSgi.findFirst({ where: { procesoId: actual.procesoId, codigo: nuevo, id: { not: id } }, select: { id: true } })) return 'duplicado';
          codigo = nuevo;
        }
      }
      await tx.documentoSgi.update({
        where: { id },
        data: {
          ...(codigo ? { codigo, tipo: d.tipo ?? actual.tipo } : {}),
          titulo: d.titulo,
          cicloRevisionMeses: d.cicloRevisionMeses,
          referenciaLegal: d.referenciaLegal,
          capitulo: d.capitulo,
          // Mediodía local: evita que la zona horaria la corra al día anterior al mostrarla.
          fechaRevision: d.fechaRevision ? new Date(`${d.fechaRevision}T12:00:00`) : d.fechaRevision,
        },
      });
      return 'ok';
    });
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
               d."nombreArchivo", (d."objectKeyArchivo" IS NOT NULL) AS tiene_archivo, d.capitulo, d."cicloRevisionMeses",
               d."oficioNumero", d."oficioAnio", d."firmadoEn",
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
        capitulo: r.capitulo ?? null,
        cicloRevisionMeses: r.cicloRevisionMeses,
        oficioNumero: r.oficioNumero ?? null,
        oficioAnio: r.oficioAnio ?? null,
        firmadoEn: r.firmadoEn ?? null,
      }),
    );
  }

  async siguienteCorrelativo(procesoId: string): Promise<number> {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.documentoSgi.findMany({ where: { procesoId }, select: { codigo: true } });
      const max = Math.max(0, ...filas.map((f) => Number(f.codigo.match(/(\d+)$/)?.[1] ?? 0)));
      return max + 1;
    });
  }

  async correlativosUsados(prefijo: string, procesoId: string): Promise<number[]> {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.documentoSgi.findMany({ where: { procesoId, codigo: { startsWith: prefijo } }, select: { codigo: true } });
      return filas.map((f) => Number(f.codigo.slice(prefijo.length))).filter(Number.isInteger);
    });
  }

  async porCodigo(codigo: string, procesoId: string): Promise<boolean> {
    return this.prisma.enTenant(async (tx) => !!(await tx.documentoSgi.findFirst({ where: { codigo, procesoId }, select: { id: true } })));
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
        where: { estado: 'APROBADO' },
        select: { id: true, codigo: true, version: true, titulo: true },
        orderBy: { codigo: 'asc' },
      }),
    );
  }
}
