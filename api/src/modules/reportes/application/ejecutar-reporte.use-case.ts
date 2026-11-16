import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { REPORTES, reportePorCodigo, type DefinicionReporte } from '../domain/definiciones';
import { generarCsv, totalesDe } from '../domain/exportar';

type Lector = (tx: PrismaClient, filtros: Record<string, string>) => Promise<Record<string, unknown>[]>;

/**
 * Ejecuta un reporte declarativo. Las columnas, etiquetas, tipos y filtros
 * salen de la `DefinicionReporte`; el acceso a datos es un lector por
 * `entidad`, compartido por todos los reportes de esa entidad.
 */
@Injectable()
export class EjecutarReporteUseCase {
  constructor(private readonly prisma: PrismaService) {}

  /** Catálogo de reportes que el rol actual puede ver. */
  catalogo() {
    const { permisos } = contextoActual();
    return {
      reportes: REPORTES.filter((r) => permisos.has(r.permiso)).map((r) => ({
        codigo: r.codigo,
        nombre: r.nombre,
        columnas: r.columnas,
        filtros: r.filtros,
      })),
    };
  }

  async datos(codigo: string, filtros: Record<string, string>) {
    const def = this.definicion(codigo);
    const filas = await this.prisma.enTenant((tx) => this.lectorDe(def.entidad)(tx, filtros));
    return {
      codigo: def.codigo,
      nombre: def.nombre,
      columnas: def.columnas,
      filas,
      totales: totalesDe(def.columnas, filas),
    };
  }

  async csv(codigo: string, filtros: Record<string, string>) {
    const def = this.definicion(codigo);
    const filas = await this.prisma.enTenant((tx) => this.lectorDe(def.entidad)(tx, filtros));
    return { nombre: def.codigo.toLowerCase(), contenido: generarCsv(def.columnas, filas) };
  }

  private definicion(codigo: string): DefinicionReporte {
    const def = reportePorCodigo(codigo);
    if (!def) throw new NotFoundException({ code: 'reporte_inexistente', detail: 'Ese reporte no existe.' });
    if (!contextoActual().permisos.has(def.permiso)) {
      throw new ForbiddenException({ code: 'permiso_insuficiente', detail: `Tu rol no incluye ${def.permiso}.` });
    }
    return def;
  }

  private lectorDe(entidad: string): Lector {
    const lector = LECTORES[entidad];
    if (!lector) throw new NotFoundException({ code: 'entidad_sin_lector', detail: `No hay lector para la entidad ${entidad}.` });
    return lector;
  }
}

/** Un lector por entidad. Un reporte nuevo sobre una entidad ya cubierta NO añade código aquí. */
const LECTORES: Record<string, Lector> = {
  async conservacion(tx) {
    return tx.$queryRaw<any[]>(Prisma.sql`
      SELECT t.rut, t.nombres || ' ' || t.apellidos AS nombre, t."fechaTermino" AS termino,
             (SELECT count(*) FROM documentos d WHERE d."trabajadorId" = t.id AND d."deletedAt" IS NULL)::int AS documentos
        FROM trabajadores t
       WHERE t."deletedAt" IS NULL AND t.estado = 'FINIQUITADO' AND t."fechaTermino" < CURRENT_DATE - INTERVAL '5 years'
       ORDER BY t."fechaTermino"
       LIMIT 5000
    `);
  },

  async trabajadores(tx, f) {
    const filas = await tx.$queryRaw<any[]>(Prisma.sql`
      SELECT t.rut,
             t.nombres || ' ' || t.apellidos AS nombre,
             c.nombre AS cargo, i.nombre AS instalacion,
             COALESCE(SUM(CASE WHEN v.estado IN ('VENCIDO','VENCE_HOY') THEN 1 ELSE 0 END), 0)::int AS "docsVencidos",
             COALESCE(SUM(CASE WHEN v.estado IN ('CRITICO','POR_VENCER') THEN 1 ELSE 0 END), 0)::int AS "docsProximos"
        FROM trabajadores t
        LEFT JOIN cargos c        ON c.id = t."cargoId"
        LEFT JOIN instalaciones i ON i.id = t."instalacionId"
        LEFT JOIN v_documento_estado v ON v."trabajadorId" = t.id
       WHERE t."deletedAt" IS NULL
         AND (${f.estado ?? null}::text IS NULL OR t.estado::text = ${f.estado ?? null}::text)
       GROUP BY t.id, c.nombre, i.nombre
       ORDER BY t.apellidos, t.nombres
       LIMIT 5000
    `);
    return filas;
  },

  async documentos(tx, f) {
    const dias = Number(f.dias) > 0 ? Number(f.dias) : 30;
    return tx.$queryRaw<any[]>(Prisma.sql`
      SELECT t.nombres || ' ' || t.apellidos AS trabajador,
             td.nombre AS tipo, v.estado,
             v."fechaVencimiento" AS vencimiento,
             v.dias_restantes AS "diasRestantes",
             u.nombre AS responsable
        FROM v_documento_estado v
        JOIN trabajadores t     ON t.id = v."trabajadorId"
        JOIN tipos_documento td ON td.id = v."tipoDocumentoId"
        LEFT JOIN usuarios u    ON u.id = v."responsableId"
       WHERE v."fechaVencimiento" IS NOT NULL
         AND v."fechaVencimiento" <= CURRENT_DATE + ${dias}::int
       ORDER BY v."fechaVencimiento" ASC
       LIMIT 5000
    `);
  },

  async sgi(tx) {
    return tx.$queryRaw<any[]>(Prisma.sql`
      SELECT d.codigo, d.titulo, p.nombre AS proceso, d.version,
             d."fechaRevision" AS "fechaRevision"
        FROM documentos_sgi d
        JOIN procesos_sgi p ON p.id = d."procesoId"
       WHERE d.estado = 'APROBADO'
       ORDER BY d.codigo
       LIMIT 5000
    `);
  },

  async auditorias(tx) {
    return tx.$queryRaw<any[]>(Prisma.sql`
      SELECT a.codigo, a.nombre, a.tipo, a.fecha,
             COALESCE(COUNT(r.id), 0)::int AS requisitos
        FROM auditorias a
        LEFT JOIN requisitos_auditoria r ON r."auditoriaId" = a.id
       WHERE a.cerrada = false
       GROUP BY a.id
       ORDER BY a.fecha ASC
       LIMIT 5000
    `);
  },
};
