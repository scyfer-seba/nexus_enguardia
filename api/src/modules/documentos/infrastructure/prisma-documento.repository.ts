import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import type { DocumentoRepositorio, FilaDocumento } from '../domain/puertos';
import { Documento } from '../domain/documento';
import type { ListarDocumentosDTO } from '../../../../packages/domain/documentos.schema';

/**
 * Adaptador de persistencia. Es la única clase del módulo que sabe que existe
 * PostgreSQL; el resto habla con la interfaz DocumentoRepositorio.
 */
@Injectable()
export class PrismaDocumentoRepositorio implements DocumentoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async guardar(doc: Documento): Promise<void> {
    await this.prisma.enTenant((tx) =>
      tx.documento.update({
        where: { id: doc.id },
        data: {
          nombre: doc.nombre,
          fechaEmision: doc.fechaEmision,
          fechaVencimiento: doc.fechaVencimiento,
        },
      }),
    );
  }

  async porId(id: string): Promise<Documento | null> {
    const row = await this.prisma.enTenant((tx) =>
      tx.documento.findFirst({ where: { id, deletedAt: null }, include: { tipo: true } }),
    );
    if (!row) return null;
    return Documento.crear({
      id: row.id,
      trabajadorId: row.trabajadorId,
      tipoDocumentoId: row.tipoDocumentoId,
      nombre: row.nombre,
      fechaEmision: row.fechaEmision,
      fechaVencimiento: row.fechaVencimiento,
      requiereVencimiento: row.tipo.requiereVencimiento,
      critico: row.tipo.critico,
    });
  }

  /**
   * Se consulta la vista v_documento_estado con SQL parametrizado (Prisma.sql
   * interpola como placeholders, nunca como texto: inmune a inyección).
   * El estado llega calculado por la base, sin recorrer filas en Node.
   */
  async listar(f: ListarDocumentosDTO) {
    const where: Prisma.Sql[] = [Prisma.sql`v."deletedAt" IS NULL`];

    if (f.estado) where.push(Prisma.sql`v.estado = ${f.estado}`);
    if (f.trabajadorId) where.push(Prisma.sql`v."trabajadorId" = ${f.trabajadorId}::uuid`);
    if (f.tipoDocumentoId) where.push(Prisma.sql`v."tipoDocumentoId" = ${f.tipoDocumentoId}::uuid`);
    if (f.instalacionId) where.push(Prisma.sql`t."instalacionId" = ${f.instalacionId}::uuid`);
    if (f.soloFavoritos) where.push(Prisma.sql`v.favorito = true`);
    if (f.q) {
      where.push(Prisma.sql`(
        t.busqueda @@ plainto_tsquery('simple', inmutable_unaccent(${f.q}))
        OR v.nombre ILIKE ${'%' + f.q + '%'}
      )`);
    }
    // Cursor compuesto (fechaVencimiento, id): estable ante inserciones.
    if (f.cursor) {
      const [fecha, id] = Buffer.from(f.cursor, 'base64url').toString().split('|');
      where.push(Prisma.sql`(v."fechaVencimiento", v.id) > (${fecha}::date, ${id}::uuid)`);
    }

    const orden =
      f.orden === 'trabajador'
        ? Prisma.sql`t.apellidos ASC, v.id ASC`
        : f.orden === 'emision'
          ? Prisma.sql`v."fechaEmision" DESC NULLS LAST, v.id ASC`
          : Prisma.sql`v."fechaVencimiento" ASC NULLS LAST, v.id ASC`;

    const filas = await this.prisma.enTenant((tx) =>
      tx.$queryRaw<any[]>(Prisma.sql`
        SELECT v.id, v.nombre, v.estado, v.dias_restantes, v."fechaEmision",
               v."fechaVencimiento", v."versionActual", v.favorito,
               t.id AS t_id, t.nombres, t.apellidos, t.rut,
               i.nombre AS instalacion,
               u.nombre AS responsable,
               td.id AS td_id, td.clave, td.nombre AS td_nombre, td.categoria, td.critico,
               dm.metadatos ->> 'periodo' AS periodo, dm."fechaRevision", td."esRevision"
          FROM v_documento_estado v
          JOIN documentos dm      ON dm.id = v.id
          JOIN trabajadores t     ON t.id = v."trabajadorId"
          JOIN tipos_documento td ON td.id = v."tipoDocumentoId"
          LEFT JOIN instalaciones i ON i.id = t."instalacionId"
          LEFT JOIN usuarios u      ON u.id = v."responsableId"
         WHERE ${Prisma.join(where, ' AND ')}
         ORDER BY ${orden}
         LIMIT ${f.limite + 1}
      `),
    );

    const pagina = filas.slice(0, f.limite);
    const siguiente = filas.length > f.limite ? pagina.at(-1) : undefined;

    return {
      filas: pagina.map(
        (r): FilaDocumento => ({
          id: r.id,
          nombre: r.nombre,
          estado: r.estado,
          diasRestantes: r.dias_restantes,
          fechaEmision: r.fechaEmision,
          fechaVencimiento: r.fechaVencimiento,
          fechaRevision: r.fechaRevision ?? null,
          versionActual: r.versionActual,
          favorito: r.favorito,
          periodo: r.periodo ?? null,
          responsable: r.responsable,
          trabajador: { id: r.t_id, nombres: r.nombres, apellidos: r.apellidos, rut: r.rut, instalacion: r.instalacion },
          tipo: { id: r.td_id, clave: r.clave, nombre: r.td_nombre, categoria: r.categoria, critico: r.critico, esRevision: r.esRevision ?? false },
        }),
      ),
      siguienteCursor: siguiente
        ? Buffer.from(`${siguiente.fechaVencimiento?.toISOString().slice(0, 10)}|${siguiente.id}`).toString('base64url')
        : undefined,
    };
  }

  async agregarVersion(v: Parameters<DocumentoRepositorio['agregarVersion']>[0]) {
    await this.prisma.enTenant((tx) => tx.documentoVersion.create({ data: v }));
  }

  async hashYaExiste(documentoId: string, hash: string) {
    const n = await this.prisma.enTenant((tx) =>
      tx.documentoVersion.count({ where: { documentoId, hashSha256: hash } }),
    );
    return n > 0;
  }
}
