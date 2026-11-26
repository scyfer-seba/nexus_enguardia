import { Controller, Get, Header, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { construirInformePdf, type TrabajadorPendiente } from './informe-pdf';
import { contextoActual } from '../../common/tenant/contexto';
import { Prisma } from '@prisma/client';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { bitacoraSchema, buscarSchema } from '../../../packages/domain/administracion.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Panel principal, bitacora y buscador global.
 *
 * Todo se calcula en PostgreSQL sobre v_documento_estado. Traer 35.000
 * documentos al servidor para contarlos en JavaScript funcionaria con los
 * datos de prueba y se caeria con los de un cliente real.
 */
@Controller('v1')
@UseGuards(PermisosGuard)
export class PanelController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('panel')
  @Requiere(PERMISOS.DOC_VER)
  async panel() {
    return this.prisma.enTenant(async (tx) => {
      const [estados, tramos, cumplimiento, dotacion, faltantes, pendientesPeriodo, desvinculacion] = await Promise.all([
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT estado, count(*)::int AS n FROM v_documento_estado GROUP BY estado
        `),
        // Curva de vencimientos en ocho tramos de quince dias.
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT (dias_restantes / 15)::int AS tramo, count(*)::int AS n
            FROM v_documento_estado
           WHERE dias_restantes BETWEEN 0 AND 119
           GROUP BY 1 ORDER BY 1
        `),
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT i.id, i.nombre,
                 count(DISTINCT t.id)::int AS dotacion,
                 count(v.id)::int AS docs,
                 count(v.id) FILTER (WHERE v.estado IN ('VENCIDO','VENCE_HOY'))::int AS malos
            FROM instalaciones i
            LEFT JOIN trabajadores t ON t."instalacionId" = i.id
                                    AND t."deletedAt" IS NULL AND t.estado IN ('ACTIVO', 'LICENCIA')
            LEFT JOIN v_documento_estado v ON v."trabajadorId" = t.id
           WHERE i."deletedAt" IS NULL
           GROUP BY i.id, i.nombre ORDER BY i.nombre
        `),
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT count(*) FILTER (WHERE estado = 'ACTIVO')::int       AS activos,
                 count(*) FILTER (WHERE estado = 'FINIQUITADO')::int  AS finiquitados,
                 count(*)::int                                        AS total
            FROM trabajadores WHERE "deletedAt" IS NULL
        `),
        // Documentacion obligatoria que directamente NO existe (no vencida:
        // ausente). Lo exigido a cada trabajador = union de lo que declara su
        // CARGO (cargos."tiposObligatorios") + los tipos que su INSTALACION
        // pide (tipos_documento."instalacionesSolicitan" contiene su
        // instalacionId). `origen` dice cual de los dos lo pide.
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT t.id, t.rut, t.nombres, t.apellidos, t."fechaIngreso",
                 COALESCE(c.nombre, '—') AS cargo, i.nombre AS instalacion,
                 req.clave AS falta, req.origen AS origen
            FROM trabajadores t
            LEFT JOIN cargos c ON c.id = t."cargoId"
            LEFT JOIN instalaciones i ON i.id = t."instalacionId"
            CROSS JOIN LATERAL (
              SELECT clave, min(origen) AS origen
                FROM (
                  SELECT unnest(COALESCE(c."tiposObligatorios", ARRAY[]::text[])) AS clave, 'cargo' AS origen
                  UNION ALL
                  SELECT td2.clave, 'instalacion' AS origen
                    FROM tipos_documento td2
                   WHERE td2.activo = true
                     AND t."instalacionId" IS NOT NULL
                     AND t."instalacionId"::text = ANY(td2."instalacionesSolicitan")
                  UNION ALL
                  -- Exigido a todo trabajador vigente (p. ej. la cédula, que pide RRHH).
                  SELECT td3.clave, 'todos' AS origen FROM tipos_documento td3 WHERE td3.activo AND td3.obligatorio
                ) u
               GROUP BY clave
            ) req
           WHERE t."deletedAt" IS NULL
             AND t.estado IN ('ACTIVO', 'LICENCIA')
             AND NOT EXISTS (
               SELECT 1 FROM documentos d
                 JOIN tipos_documento td ON td.id = d."tipoDocumentoId"
                WHERE d."trabajadorId" = t.id
                  AND d."deletedAt" IS NULL
                  AND td.clave = req.clave
             )
           ORDER BY t.apellidos, t.nombres
           LIMIT 300
        `),
        // Lo que la plataforma pidió por período (primer día hábil de cada mes) y aún no tiene documento.
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT t.id, t.rut, t.nombres, t.apellidos, t."fechaIngreso",
                 COALESCE(c.nombre, '—') AS cargo, i.nombre AS instalacion,
                 td.clave AS falta, 'periodo' AS origen, e.periodo
            FROM exigencias_periodo e
            JOIN trabajadores t ON t.id = e."trabajadorId" AND t."deletedAt" IS NULL
            JOIN tipos_documento td ON td.id = e."tipoDocumentoId" AND td.activo AND td.periodico
            LEFT JOIN cargos c ON c.id = t."cargoId"
            LEFT JOIN instalaciones i ON i.id = t."instalacionId"
           WHERE NOT EXISTS (
             SELECT 1 FROM documentos d
              WHERE d."trabajadorId" = e."trabajadorId" AND d."tipoDocumentoId" = e."tipoDocumentoId"
                AND d."deletedAt" IS NULL AND d.metadatos ->> 'periodo' = e.periodo
           )
           ORDER BY e.periodo DESC, td.nombre, t.apellidos, t.nombres
           LIMIT 2000
        `),
        // Al desvincular se exigen el finiquito firmado y el comprobante de término (carta / comprobante DT).
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT t.id, t.rut, t.nombres, t.apellidos, t."fechaIngreso", t."fechaTermino",
                 COALESCE(c.nombre, '—') AS cargo, i.nombre AS instalacion,
                 req.clave AS falta, 'desvinculacion' AS origen
            FROM trabajadores t
            CROSS JOIN (VALUES ('finiquito'), ('dictamen_1315')) AS req(clave)
            LEFT JOIN cargos c ON c.id = t."cargoId"
            LEFT JOIN instalaciones i ON i.id = t."instalacionId"
           WHERE t."deletedAt" IS NULL AND t.estado = 'FINIQUITADO'
             AND NOT EXISTS (
               SELECT 1 FROM documentos d JOIN tipos_documento td ON td.id = d."tipoDocumentoId"
                WHERE d."trabajadorId" = t.id AND d."deletedAt" IS NULL AND td.clave = req.clave)
           ORDER BY t."fechaTermino" DESC NULLS LAST, t.apellidos
        `),
      ]);

      const porEstado = Object.fromEntries(estados.map((e) => [e.estado, e.n]));
      return {
        estados: porEstado,
        tramos: Array.from({ length: 8 }, (_, i) => ({
          desde: i * 15,
          hasta: i * 15 + 14,
          n: tramos.find((t) => t.tramo === i)?.n ?? 0,
        })),
        cumplimiento: cumplimiento.map((c) => ({
          ...c,
          pct: c.docs ? Math.round(((c.docs - c.malos) / c.docs) * 100) : 100,
        })),
        dotacion: dotacion[0],
        faltantes: [...faltantes, ...pendientesPeriodo, ...desvinculacion],
      };
    });
  }

  /**
   * «Generar informe»: PDF con la identidad de la empresa con lo que le falta, está vencido o por vencer a cada
   * trabajador ACTIVO (y, de los desvinculados, solo sus mensuales y el cierre). Mismo cálculo que el panel.
   */
  @Get('panel/informe-pendientes')
  @Requiere(PERMISOS.DOC_VER)
  async informePendientes(@Res() res: Response, @Query('area') areaParam?: string, @Query('orden') orden?: string, @Query('clientes') clientesQ?: string, @Query('instalaciones') instQ?: string) {
    const soloCli = new Set((clientesQ ?? '').split('|').filter(Boolean)), soloInst = new Set((instQ ?? '').split('|').filter(Boolean));
    // Prevención = categorías «Prevención…»; Recursos Humanos = todo lo demás. Sin área: todo.
    const area = areaParam === 'prevencion' ? 'Prevención de Riesgos' : areaParam === 'rrhh' ? 'Recursos Humanos' : undefined;
    const esPrev = (categoria: string | undefined) => /^prevenci/i.test(categoria ?? '');
    const incluye = (categoria: string | undefined) => !area || esPrev(categoria) === (area === 'Prevención de Riesgos');
    const { tenantId, usuarioId } = contextoActual();
    const panel = await this.panel();
    const datos = await this.prisma.enTenant(async (tx) => {
      const [empresa, usuario, tipos, vencen, insts] = await Promise.all([
        tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
        tx.usuario.findUnique({ where: { id: usuarioId }, select: { nombre: true } }),
        tx.tipoDocumento.findMany({ select: { clave: true, nombre: true, categoria: true } }),
        // Vencidos y por vencer (30 días) de activos, sin mensuales. Más el contrato de un vínculo anterior (reincorporados).
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT t.id, t.rut, t.nombres, t.apellidos, t.estado::text AS estado, i.nombre AS instalacion,
                 td.nombre AS tipo, td.categoria, d.nombre, d."fechaVencimiento"
            FROM documentos d
            JOIN trabajadores t ON t.id = d."trabajadorId" AND t."deletedAt" IS NULL AND t.estado IN ('ACTIVO', 'LICENCIA')
            JOIN tipos_documento td ON td.id = d."tipoDocumentoId" AND NOT td.periodico
            LEFT JOIN instalaciones i ON i.id = t."instalacionId"
           WHERE d."deletedAt" IS NULL
             AND (d."fechaVencimiento" < current_date + 30 OR d.nombre ILIKE '%vínculo anterior%')
           ORDER BY t.apellidos, t.nombres, td.nombre`),
        tx.instalacion.findMany({ select: { nombre: true, cliente: true } }),
      ]);
      const clienteDe = new Map(insts.map((x) => [x.nombre, x.cliente]));
      const nombreTipo = new Map(tipos.map((x) => [x.clave, x.nombre]));
      const categoriaTipo = new Map(tipos.map((x) => [x.clave, x.categoria]));
      const fmt = (d: Date | string) => new Date(d).toISOString().slice(0, 10).split('-').reverse().join('-');
      const por = new Map<string, TrabajadorPendiente>();
      const de = (r: any) => {
        if (!por.has(r.id)) por.set(r.id, { rut: r.rut, nombre: `${r.nombres} ${r.apellidos}`, instalacion: r.instalacion ?? null, estado: r.estado ?? 'ACTIVO', items: [] });
        return por.get(r.id)!;
      };
      for (const r of vencen) {
        if (!incluye(r.categoria)) continue;
        if (/vínculo anterior/i.test(r.nombre)) { de(r).items.push({ documento: 'Contrato de trabajo vigente', situacion: 'Falta', detalle: 'solo está el del vínculo anterior' }); continue; }
        const vencido = new Date(r.fechaVencimiento) < new Date(new Date().toDateString());
        de(r).items.push({ documento: r.tipo, situacion: vencido ? 'Vencido' : 'Por vencer', detalle: `${vencido ? 'venció' : 'vence'} el ${fmt(r.fechaVencimiento)}` });
      }
      for (const x of panel.faltantes as any[]) {
        if (!incluye(categoriaTipo.get(x.falta))) continue;
        const t = de({ ...x, estado: x.origen === 'desvinculacion' ? 'FINIQUITADO' : (x.estado ?? 'ACTIVO') });
        const doc = nombreTipo.get(x.falta) ?? x.falta;
        if (x.origen === 'periodo') t.items.push({ documento: doc, situacion: 'Mensual pendiente', detalle: `período ${["ENE","FEB","MAR","ABR","MAY","JUN","JUL","AGO","SEP","OCT","NOV","DIC"][+x.periodo.slice(5) - 1]}. ${x.periodo.slice(0, 4)}` });
        else if (x.origen === 'desvinculacion') t.items.push({ documento: doc, situacion: 'Cierre de desvinculación', detalle: x.fechaTermino ? `término ${fmt(x.fechaTermino)}` : '' });
        else t.items.push({ documento: doc, situacion: 'Falta', detalle: x.origen === 'instalacion' ? 'lo pide la instalación' : 'lo exige el cargo' });
      }
      const logo = (empresa.config as any)?.logo;
      return {
        empresa: { nombre: empresa.nombre, rut: empresa.rut, logo: logo?.base64 ? { datos: Buffer.from(logo.base64, 'base64'), mime: logo.mime as string } : undefined },
        generadoPor: usuario?.nombre ?? 'Usuario',
        area,
        // Agrupado: cliente (y dentro, instalación) o solo instalación; sin orden, por trabajador como antes.
        trabajadores: [...por.values()].filter((t) =>
          (!soloCli.size || soloCli.has((t.instalacion && clienteDe.get(t.instalacion)) || '')) && (!soloInst.size || soloInst.has(t.instalacion ?? ''))).map((t) => {
          const inst = t.instalacion ?? 'Sin instalación', cli = (t.instalacion && clienteDe.get(t.instalacion)) || 'Sin cliente';
          return { ...t, grupo: orden === 'cliente' ? `${cli} · ${inst}` : orden === 'instalacion' ? inst : undefined };
        }).sort((a, b) => (a.grupo ?? '').localeCompare(b.grupo ?? '') || (a.estado === 'ACTIVO' ? 0 : 1) - (b.estado === 'ACTIVO' ? 0 : 1) || a.nombre.localeCompare(b.nombre)),
      };
    });
    const pdf = await construirInformePdf(datos);
    const nombre = `Informe de pendientes${area ? ` ${area}` : ''} ${new Date().toISOString().slice(0, 10)}`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}.pdf"; filename*=UTF-8''${encodeURIComponent(nombre)}.pdf`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(pdf));
  }

  /**
   * Bitacora con filtros.
   *
   * `entidad` es el segundo segmento de la ruta que se audito
   * ('documentos', 'personal', 'usuarios'...). La pantalla los recibe aqui en
   * vez de inventarse etiquetas propias: cuando aparezca un modulo nuevo, el
   * filtro lo incluye solo.
   */
  @Get('bitacora')
  @Requiere(PERMISOS.ADM_BITACORA)
  async bitacora(@Query(new ZodPipe(bitacoraSchema)) f: any) {
    return this.prisma.enTenant(async (tx) => {
      const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
      if (f.entidad) where.push(Prisma.sql`b.entidad = ${f.entidad}`);
      if (f.desde) where.push(Prisma.sql`b."createdAt" >= ${f.desde}`);
      if (f.hasta) where.push(Prisma.sql`b."createdAt" < ${f.hasta}`);
      if (f.q) {
        where.push(Prisma.sql`(b.accion ILIKE ${'%' + f.q + '%'} OR u.nombre ILIKE ${'%' + f.q + '%'})`);
      }

      const [filas, entidades] = await Promise.all([
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT b.id, b."createdAt", b.accion, b.entidad, b."entidadId", b.ip,
                 b."datosDespues", u.nombre AS usuario
            FROM bitacora b
            LEFT JOIN usuarios u ON u.id = b."usuarioId"
           WHERE ${Prisma.join(where, ' AND ')}
           ORDER BY b."createdAt" DESC
           LIMIT ${f.limite}
        `),
        // Valores reales de `entidad`, para que los chips no se desalineen
        // nunca mas con lo que devuelve la API.
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT entidad, count(*)::int AS n
            FROM bitacora
           GROUP BY entidad ORDER BY n DESC
        `),
      ]);

      return { filas, entidades };
    });
  }

  @Get('bitacora/exportar')
  @Requiere(PERMISOS.ADM_BITACORA)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="bitacora.csv"')
  async exportarBitacora(@Query(new ZodPipe(bitacoraSchema)) f: any) {
    const { filas } = await this.bitacora({ ...f, limite: 500 });
    const cabecera = ['Fecha', 'Hora', 'Usuario', 'Accion', 'Entidad', 'Id afectado', 'IP'];
    const lineas = filas.map((b: any) =>
      [
        new Date(b.createdAt).toLocaleDateString('es-CL'),
        new Date(b.createdAt).toLocaleTimeString('es-CL'),
        b.usuario ?? 'Sistema',
        b.accion,
        b.entidad,
        b.entidadId ?? '',
        b.ip ?? '',
      ].map(csv).join(';'),
    );
    return '\uFEFF' + [cabecera.join(';'), ...lineas].join('\r\n');
  }

  /**
   * Buscador global.
   *
   * Los trabajadores se resuelven con el indice `busqueda` (tsvector con
   * unaccent): "munoz" encuentra "Munoz" y "12345678" encuentra el RUT con
   * puntos. Documentos e instalaciones usan trigramas, que toleran el error
   * de tipeo. Antes esto filtraba en memoria sobre lo que ya estuviera
   * cargado, asi que no encontraba nada fuera de las primeras 500 fichas.
   */
  @Get('buscar')
  @Requiere(PERMISOS.PERSONAL_VER)
  async buscar(@Query(new ZodPipe(buscarSchema)) f: any) {
    const patron = `%${f.q}%`;
    // Se buscan tambien los digitos sueltos: quien escribe un RUT lo hace con
    // puntos o sin ellos, indistintamente.
    const soloDigitos = f.q.replace(/[^0-9kK]/g, '');
    // El patron del RUT se arma FUERA de la plantilla (Prisma.sql no admite
    // comillas invertidas anidadas). Sin digitos (busqueda por NOMBRE) se
    // manda null y el WHERE anula esa rama.
    // Antes iba un byte nulo que Postgres rechaza ('invalid byte sequence for
    // encoding UTF8: 0x00') y hacia fallar TODA la consulta de busqueda.
    const patronRut: string | null = soloDigitos ? '%' + soloDigitos + '%' : null;

    return this.prisma.enTenant(async (tx) => {
      const [trabajadores, documentos, instalaciones, cargos] = await Promise.all([
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT t.id, t.rut, t.nombres, t.apellidos,
                 c.nombre AS cargo, i.nombre AS instalacion
            FROM trabajadores t
            LEFT JOIN cargos c        ON c.id = t."cargoId"
            LEFT JOIN instalaciones i ON i.id = t."instalacionId"
           WHERE t."deletedAt" IS NULL
             AND (
               -- Palabra completa (rápido, con GIN + unaccent): "munoz" → "Muñoz".
               t.busqueda @@ plainto_tsquery('simple', inmutable_unaccent(${f.q}))
               -- Prefijo o fragmento del nombre: "seba" → "Sebastián".
               OR inmutable_unaccent(t.nombres || ' ' || t.apellidos) ILIKE inmutable_unaccent(${patron})
               OR replace(t.rut, '.', '') ILIKE ${patronRut}
             )
           ORDER BY t.apellidos, t.nombres
           LIMIT ${f.limite}
        `),
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT v.id, v.nombre, v.estado, v."fechaVencimiento",
                 td.nombre AS tipo, t.nombres, t.apellidos
            FROM v_documento_estado v
            JOIN tipos_documento td ON td.id = v."tipoDocumentoId"
            JOIN trabajadores t     ON t.id = v."trabajadorId"
           WHERE v.nombre ILIKE ${patron} OR td.nombre ILIKE ${patron}
           ORDER BY v."fechaVencimiento" ASC NULLS LAST
           LIMIT ${f.limite}
        `),
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT id, nombre, cliente, comuna
            FROM instalaciones
           WHERE "deletedAt" IS NULL
             AND (nombre ILIKE ${patron} OR cliente ILIKE ${patron} OR comuna ILIKE ${patron})
           LIMIT ${f.limite}
        `),
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT id, nombre, familia FROM cargos WHERE nombre ILIKE ${patron} LIMIT ${f.limite}
        `),
      ]);

      return { trabajadores, documentos, instalaciones, cargos };
    });
  }
}

const csv = (v: unknown) => {
  const s = String(v ?? '');
  const limpio = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";\r\n]/.test(limpio) ? `"${limpio.replace(/"/g, '""')}"` : limpio;
};
