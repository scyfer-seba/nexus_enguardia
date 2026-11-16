import {
  Body, ConflictException, Controller, Get, Header, NotFoundException,
  Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { construirFichaPdf } from './ficha-pdf';
import { Prisma } from '@prisma/client';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { crearTrabajadorSchema, editarTrabajadorSchema } from '../../../packages/domain/administracion.schema';
import { formatearRut } from '../../../packages/domain/rut';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';

@Controller('v1/personal')
@UseGuards(PermisosGuard)
export class PersonalController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Listado con el resumen documental de cada trabajador.
   *
   * El conteo de documentos al día y vencidos se hace en la base con una
   * subconsulta agregada, no trayendo los documentos a Node para contarlos:
   * con 5.000 trabajadores eso serían 35.000 filas por pantalla.
   */
  @Get()
  @Requiere(PERMISOS.PERSONAL_VER)
  async listar(@Query('limite') limite = '500') {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT t.id, t.rut, t.nombres, t.apellidos, t.email, t.telefono, t.comuna,
               t.direccion, t.afp, t.salud, t.banco, t."tipoCuenta", t.estado,
               t."fechaNacimiento", t."fechaIngreso", t."fechaTermino", t.observaciones,
               t."cargoId", t."instalacionId", t."supervisorId",
               c.nombre AS cargo,
               i.nombre AS instalacion,
               s.nombres || ' ' || s.apellidos AS supervisor,
               COALESCE(d.total, 0)::int    AS docs_total,
               COALESCE(d.vencidos, 0)::int AS docs_vencidos,
               COALESCE(d.proximos, 0)::int AS docs_proximos
          FROM trabajadores t
          LEFT JOIN cargos c        ON c.id = t."cargoId"
          LEFT JOIN instalaciones i ON i.id = t."instalacionId"
          LEFT JOIN trabajadores s  ON s.id = t."supervisorId"
          LEFT JOIN LATERAL (
            -- count() en PostgreSQL devuelve bigint y Prisma lo entrega como
            -- BigInt de JavaScript, que JSON.stringify no sabe serializar.
            -- Se convierte a int aqui, en la consulta.
            SELECT count(*)::int AS total,
                   count(*) FILTER (WHERE v.estado IN ('VENCIDO','VENCE_HOY'))::int  AS vencidos,
                   count(*) FILTER (WHERE v.estado IN ('CRITICO','POR_VENCER'))::int AS proximos
              FROM v_documento_estado v
             WHERE v."trabajadorId" = t.id
          ) d ON true
         WHERE t."deletedAt" IS NULL
         ORDER BY t.apellidos, t.nombres
         LIMIT ${Number(limite)}
      `);
      return { filas: filas.map(normalizar) };
    });
  }

  /**
   * Nómina en CSV. Mismo formato que el informe documental —`;`, BOM y
   * escape anti-fórmulas— porque lo abre la misma persona en el mismo Excel.
   * Se declara antes de ':id' para que Nest no lea 'exportar' como un uuid.
   */
  @Get('exportar')
  @Requiere(PERMISOS.PERSONAL_VER)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="nomina.csv"')
  async exportar() {
    const { filas } = await this.listar('5000');
    const cabecera = [
      'RUT', 'Nombres', 'Apellidos', 'Cargo', 'Instalacion', 'Estado',
      'Ingreso', 'Termino', 'Comuna', 'Telefono', 'Correo',
      'AFP', 'Salud', 'Documentos', 'Vencidos', 'Por vencer',
    ];
    const lineas = filas.map((t: any) =>
      [
        conPuntos(t.rut), t.nombres, t.apellidos, t.cargo ?? '', t.instalacion ?? '', t.estado,
        fecha(t.fechaIngreso), fecha(t.fechaTermino), t.comuna ?? '', t.telefono ?? '', t.email ?? '',
        t.afp ?? '', t.salud ?? '', t.docsTotal, t.docsVencidos, t.docsProximos,
      ].map(csv).join(';'),
    );
    return '\uFEFF' + [cabecera.join(';'), ...lineas].join('\r\n');
  }

  /**
   * «Ficha del trabajador» en PDF: identificación, antecedentes contractuales y estado del expediente.
   * Sin sueldo ni cuenta bancaria. Del expediente solo lista el contrato de trabajo y el OS10.
   */
  @Get(':id/ficha-pdf')
  @Requiere(PERMISOS.PERSONAL_VER)
  async fichaPdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { tenantId, usuarioId } = contextoActual();
    const datos = await this.prisma.enTenant(async (tx) => {
      const t = await tx.trabajador.findFirst({
        where: { id, deletedAt: null },
        include: { cargo: true, instalacion: true, supervisor: { select: { nombres: true, apellidos: true } } },
      });
      if (!t) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'Ese trabajador no existe.' });
      const [empresa, usuario, docs] = await Promise.all([
        tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
        tx.usuario.findUnique({ where: { id: usuarioId }, select: { nombre: true } }),
        tx.documento.findMany({ where: { trabajadorId: id, deletedAt: null, tipo: { clave: { in: ['contrato', 'os10'] } } }, include: { tipo: true }, orderBy: { createdAt: 'asc' } }),
      ]);
      const logo = (empresa.config as any)?.logo;
      return {
        empresa: { nombre: empresa.nombre, rut: empresa.rut, logo: logo?.base64 ? { datos: Buffer.from(logo.base64, 'base64'), mime: logo.mime as string } : undefined },
        generadoPor: usuario?.nombre ?? 'Usuario',
        trabajador: {
          ...t, cargo: t.cargo?.nombre ?? null, instalacion: t.instalacion?.nombre ?? null, cliente: t.instalacion?.cliente ?? null,
          direccionInstalacion: [t.instalacion?.direccion, t.instalacion?.comuna].filter(Boolean).join(', ') || null,
          supervisor: t.supervisor ? `${t.supervisor.nombres} ${t.supervisor.apellidos}` : null,
        },
        documentos: docs.map((x) => ({ nombre: x.tipo.nombre, categoria: x.tipo.categoria, fechaEmision: x.fechaEmision, fechaVencimiento: x.fechaVencimiento }))
          .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.nombre.localeCompare(b.nombre)),
      };
    });
    const pdf = await construirFichaPdf(datos);
    const nombre = `Ficha - ${datos.trabajador.nombres} ${datos.trabajador.apellidos}`.replace(/[^\w.\- ]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}.pdf"; filename*=UTF-8''${encodeURIComponent(`Ficha - ${datos.trabajador.nombres} ${datos.trabajador.apellidos}`)}.pdf`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(pdf));
  }

  /** Ficha completa. La cuenta bancaria solo viaja con permiso explicito. */
  @Get(':id')
  @Requiere(PERMISOS.PERSONAL_VER)
  async ficha(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const t = await tx.trabajador.findFirst({
        where: { id, deletedAt: null },
        include: { cargo: true, instalacion: true, supervisor: { select: { nombres: true, apellidos: true } } },
      });
      if (!t) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'Ese trabajador no existe.' });

      const { cuentaBancaria, ...resto } = t;
      return {
        ...resto,
        cargo: t.cargo?.nombre ?? null,
        instalacion: t.instalacion?.nombre ?? null,
        supervisor: t.supervisor ? `${t.supervisor.nombres} ${t.supervisor.apellidos}` : null,
        // Siempre enmascarada en la ficha. Ver el numero completo es una
        // accion aparte (POST :id/cuenta) que queda registrada.
        cuentaBancaria: cuentaBancaria ? `****${cuentaBancaria.slice(-4)}` : null,
      };
    });
  }

  /**
   * Historial real del trabajador, reconstruido desde la bitacora y el
   * versionado. Antes esta pestana mostraba cinco eventos inventados, iguales
   * para todos.
   */
  @Get(':id/historial')
  @Requiere(PERMISOS.PERSONAL_VER)
  async historial(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const t = await tx.trabajador.findFirst({
        where: { id, deletedAt: null },
        include: { cargo: true, instalacion: true },
      });
      if (!t) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'Ese trabajador no existe.' });

      const [versiones, registros] = await Promise.all([
        // Cada version de documento es un hecho verificable, con fecha y autor.
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT dv.version, dv."subidoAt", dv.nota, td.nombre AS tipo, td.critico,
                 u.nombre AS autor
            FROM documento_versiones dv
            JOIN documentos d       ON d.id = dv."documentoId"
            JOIN tipos_documento td ON td.id = d."tipoDocumentoId"
            LEFT JOIN usuarios u    ON u.id = dv."subidoPorId"
           WHERE d."trabajadorId" = ${id}::uuid AND d."deletedAt" IS NULL
           ORDER BY dv."subidoAt" DESC
           LIMIT 40
        `),
        // Y la bitacora aporta las ediciones de la ficha.
        tx.$queryRaw<any[]>(Prisma.sql`
          SELECT b."createdAt", b.accion, u.nombre AS autor
            FROM bitacora b
            LEFT JOIN usuarios u ON u.id = b."usuarioId"
           WHERE b."entidadId" = ${id}::uuid
           ORDER BY b."createdAt" DESC
           LIMIT 40
        `),
      ]);

      const eventos = [
        ...versiones.map((v) => ({
          fecha: v.subidoAt,
          titulo: v.version === 1 ? `${v.tipo} cargado` : `${v.tipo} renovado (v${v.version})`,
          detalle: `${v.nota ?? 'Sin nota'} - ${v.autor ?? 'Sistema'}`,
          destacado: !!v.critico,
        })),
        ...registros.map((r) => ({
          fecha: r.createdAt,
          titulo: r.accion.startsWith('POST') ? 'Ficha creada' : 'Ficha actualizada',
          detalle: r.autor ?? 'Sistema',
          destacado: false,
        })),
        {
          fecha: t.fechaIngreso,
          titulo: 'Ingreso a la empresa',
          detalle: `Contratado como ${t.cargo?.nombre ?? 'sin cargo'} en ${t.instalacion?.nombre ?? 'sin instalacion'}`,
          destacado: false,
        },
      ].sort((a, b) => +new Date(b.fecha) - +new Date(a.fecha));

      return { eventos };
    });
  }

  @Post()
  @Requiere(PERMISOS.PERSONAL_CREAR)
  async crear(@Body(new ZodPipe(crearTrabajadorSchema)) dto: any) {
    const { tenantId, usuarioId } = contextoActual();

    return this.prisma.enTenant(async (tx) => {
      const existe = await tx.trabajador.findFirst({ where: { rut: dto.rut } });
      if (existe) {
        throw new ConflictException({
          code: 'rut_duplicado',
          detail: `Ya existe una ficha con el RUT ${conPuntos(dto.rut)}.`,
        });
      }
      return tx.trabajador.create({
        data: { tenantId, creadoPorId: usuarioId, ...dto },
        select: { id: true, rut: true, nombres: true, apellidos: true },
      });
    });
  }

  @Patch(':id')
  @Requiere(PERMISOS.PERSONAL_CREAR)
  async editar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(editarTrabajadorSchema)) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const actual = await tx.trabajador.findFirst({ where: { id, deletedAt: null } });
      if (!actual) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'Ese trabajador no existe.' });

      if (dto.rut && dto.rut !== actual.rut) {
        const choque = await tx.trabajador.findFirst({ where: { rut: dto.rut, id: { not: id } } });
        if (choque) {
          throw new ConflictException({ code: 'rut_duplicado', detail: 'Otro trabajador ya tiene ese RUT.' });
        }
      }
      // Un trabajador no puede ser su propio supervisor.
      if (dto.supervisorId === id) {
        throw new ConflictException({
          code: 'supervisor_invalido',
          detail: 'Un trabajador no puede supervisarse a si mismo.',
        });
      }

      // Desvinculación: exige la fecha de término; con ella se piden de inmediato los mensuales del período en
      // que dejó de trabajar (finiquito y comprobante de término los pide el panel) y se retira lo que se le haya
      // pedido de meses posteriores, en los que ya no trabajó.
      const estado = dto.estado ?? actual.estado;
      const termino = dto.fechaTermino ?? actual.fechaTermino;
      if (estado === 'FINIQUITADO' && !termino) {
        throw new ConflictException({ code: 'falta_fecha_termino', detail: 'Para desvincular indica la fecha de término.' });
      }
      await tx.trabajador.update({ where: { id }, data: dto });
      if (estado === 'FINIQUITADO') {
        const { tenantId } = contextoActual();
        await tx.$executeRaw`
          DELETE FROM exigencias_periodo e
           WHERE e."trabajadorId" = ${id}::uuid AND e.periodo > to_char(${termino}::date, 'YYYY-MM')
             AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d."trabajadorId" = e."trabajadorId"
                               AND d."tipoDocumentoId" = e."tipoDocumentoId" AND d."deletedAt" IS NULL
                               AND d.metadatos ->> 'periodo' = e.periodo)`;
        await tx.$executeRaw`
          INSERT INTO exigencias_periodo ("tenantId", "trabajadorId", "tipoDocumentoId", periodo)
          SELECT ${tenantId}::uuid, ${id}::uuid, td.id, to_char(${termino}::date, 'YYYY-MM')
            FROM tipos_documento td
           WHERE td.periodico AND td.activo
             AND date_trunc('month', ${termino}::date) >= date_trunc('month', ${actual.fechaIngreso}::date)
          ON CONFLICT DO NOTHING`;
      }
      return { id, actualizado: true };
    });
  }

  /**
   * Revelar la cuenta bancaria completa.
   *
   * Es POST y no GET a proposito: asi el interceptor de auditoria lo registra
   * —solo audita escrituras— y queda constancia de quien miro un dato
   * sensible, que es exactamente lo que exige la Ley 21.719.
   */
  @Post(':id/cuenta')
  @Requiere(PERMISOS.PERSONAL_BANCARIO)
  async revelarCuenta(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const t = await tx.trabajador.findFirst({
        where: { id, deletedAt: null },
        select: { id: true, banco: true, tipoCuenta: true, cuentaBancaria: true },
      });
      if (!t) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'Ese trabajador no existe.' });
      return { id: t.id, banco: t.banco, tipoCuenta: t.tipoCuenta, cuentaBancaria: t.cuentaBancaria ?? null };
    });
  }
}

/**
 * Se arma la respuesta campo por campo en vez de esparcir la fila cruda: asi
 * no se escapa ninguna columna interna (`docs_total`, `busqueda`...) ni tipos
 * que el JSON no admite.
 */
const normalizar = (r: any) => ({
  id: r.id,
  rut: r.rut,
  nombres: r.nombres,
  apellidos: r.apellidos,
  email: r.email,
  telefono: r.telefono,
  comuna: r.comuna,
  direccion: r.direccion,
  afp: r.afp,
  salud: r.salud,
  banco: r.banco,
  tipoCuenta: r.tipoCuenta,
  estado: r.estado,
  fechaNacimiento: r.fechaNacimiento,
  fechaIngreso: r.fechaIngreso,
  fechaTermino: r.fechaTermino,
  observaciones: r.observaciones,
  cargoId: r.cargoId,
  instalacionId: r.instalacionId,
  supervisorId: r.supervisorId,
  cargo: r.cargo,
  instalacion: r.instalacion,
  supervisor: r.supervisor,
  docsTotal: Number(r.docs_total),
  docsVencidos: Number(r.docs_vencidos),
  docsProximos: Number(r.docs_proximos),
});

const fecha = (d: Date | null) => (d ? new Date(d).toLocaleDateString('es-CL') : '');

/** El RUT con puntos evita que Excel lo interprete como numero y lo redondee. */
const conPuntos = (rut: string) => {
  try {
    return formatearRut(rut);
  } catch {
    return rut;
  }
};

const csv = (v: unknown) => {
  const s = String(v ?? '');
  const limpio = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";\r\n]/.test(limpio) ? `"${limpio.replace(/"/g, '""')}"` : limpio;
};
