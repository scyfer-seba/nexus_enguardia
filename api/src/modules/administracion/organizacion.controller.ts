import { Body, ConflictException, Controller, Delete, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import {
  cargoSchema,
  editarTipoDocumentoSchema,
  instalacionSchema,
  tipoDocumentoSchema,
} from '../../../packages/domain/administracion.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';

/** Una oficina administrativa/central no tiene cliente externo ni turnos. */
const sinClienteSiAdministrativa = (dto: any) =>
  dto?.administrativa ? { ...dto, cliente: null, turnos: null } : dto;

/**
 * Escritura de los catálogos de la empresa.
 *
 * La lectura sigue viviendo en `/v1/catalogos`, que la interfaz pide una vez
 * al arrancar. Aquí solo está el alta y la edición, que es lo que faltaba para
 * que los botones "Nueva instalación", "Nuevo cargo" y "Nuevo tipo" dejaran de
 * ser adornos.
 */
@Controller('v1')
@UseGuards(PermisosGuard)
export class OrganizacionController {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Clientes ────────────────────────────────────────────────────────────
  // Un cliente es el agrupador de sus instalaciones (campo `cliente`). Los creados
  // vacíos viven en `tenants.config.clientes`; en cuanto tienen instalaciones
  // también aparecen por ellas.

  @Post('clientes')
  @Requiere(PERMISOS.ADM_CONFIG)
  async crearCliente(@Body(new ZodPipe(z.object({ nombre: z.string().trim().min(2).max(120) }))) dto: { nombre: string }) {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const previo = (t?.config ?? {}) as any;
    const declarados: string[] = Array.isArray(previo.clientes) ? previo.clientes : [];
    const existentes = await this.prisma.enTenant((tx) => tx.instalacion.findMany({ where: { deletedAt: null, cliente: { not: null } }, select: { cliente: true }, distinct: ['cliente'] }));
    const todos = [...declarados, ...existentes.map((i) => i.cliente!)];
    if (todos.some((c) => c.toLowerCase() === dto.nombre.toLowerCase())) {
      throw new ConflictException({ code: 'nombre_duplicado', detail: 'Ya existe un cliente con ese nombre.' });
    }
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { config: { ...previo, clientes: [...declarados, dto.nombre] } as Prisma.InputJsonObject },
    });
    return { nombre: dto.nombre };
  }

  // ─── Instalaciones ───────────────────────────────────────────────────────

  @Post('instalaciones')
  @Requiere(PERMISOS.ADM_CONFIG)
  async crearInstalacion(@Body(new ZodPipe(instalacionSchema)) dto: any) {
    const { tenantId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      await this.exigirNombreLibre(tx, 'instalacion', dto.nombre);
      return tx.instalacion.create({ data: { tenantId, ...sinClienteSiAdministrativa(dto) } });
    });
  }

  @Patch('instalaciones/:id')
  @Requiere(PERMISOS.ADM_CONFIG)
  async editarInstalacion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(instalacionSchema.partial())) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const actual = await tx.instalacion.findFirst({ where: { id, deletedAt: null } });
      if (!actual) throw new NotFoundException({ code: 'instalacion_inexistente', detail: 'Esa instalación no existe.' });
      if (dto.nombre && dto.nombre !== actual.nombre) await this.exigirNombreLibre(tx, 'instalacion', dto.nombre);
      // Si queda (o ya era) administrativa, no tiene cliente ni turnos: se
      // fuerzan a NULL aunque el body mande otra cosa.
      const esAdmin = dto.administrativa ?? actual.administrativa;
      const data = esAdmin ? { ...dto, cliente: null, turnos: null } : dto;
      return tx.instalacion.update({ where: { id }, data });
    });
  }

  /**
   * Baja lógica (`deletedAt`): la instalación desaparece de los selectores pero
   * las fichas históricas que la citan siguen resolviendo el nombre. Se rechaza
   * si aún hay trabajadores asignados, para no dejar fichas apuntando a "—".
   */
  @Delete('instalaciones/:id')
  @Requiere(PERMISOS.ADM_CONFIG)
  async eliminarInstalacion(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const inst = await tx.instalacion.findFirst({ where: { id, deletedAt: null } });
      if (!inst) throw new NotFoundException({ code: 'instalacion_inexistente', detail: 'Esa instalación no existe.' });
      const enUso = await tx.trabajador.count({ where: { instalacionId: id, deletedAt: null } });
      if (enUso > 0) {
        throw new ConflictException({
          code: 'instalacion_en_uso',
          detail: `No se puede eliminar: ${enUso} ${enUso === 1 ? 'trabajador sigue asignado' : 'trabajadores siguen asignados'} a esta instalación. Reasígnalos primero.`,
        });
      }
      await tx.instalacion.update({ where: { id }, data: { deletedAt: new Date(), activa: false } });
      return { id, ok: true };
    });
  }

  // ─── Cargos ──────────────────────────────────────────────────────────────

  @Post('cargos')
  @Requiere(PERMISOS.ADM_CONFIG)
  async crearCargo(@Body(new ZodPipe(cargoSchema)) dto: any) {
    const { tenantId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      await this.exigirNombreLibre(tx, 'cargo', dto.nombre);
      return tx.cargo.create({ data: { tenantId, ...dto } });
    });
  }

  @Patch('cargos/:id')
  @Requiere(PERMISOS.ADM_CONFIG)
  async editarCargo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cargoSchema.partial())) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const actual = await tx.cargo.findFirst({ where: { id } });
      if (!actual) throw new NotFoundException({ code: 'cargo_inexistente', detail: 'Ese cargo no existe.' });
      if (dto.nombre && dto.nombre !== actual.nombre) await this.exigirNombreLibre(tx, 'cargo', dto.nombre);
      return tx.cargo.update({ where: { id }, data: dto });
    });
  }

  // ─── Tipos de documento ──────────────────────────────────────────────────

  @Post('tipos-documento')
  @Requiere(PERMISOS.ADM_CONFIG)
  async crearTipo(@Body(new ZodPipe(tipoDocumentoSchema)) dto: any) {
    const { tenantId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      const existe = await tx.tipoDocumento.findFirst({ where: { clave: dto.clave } });
      if (existe) {
        throw new ConflictException({ code: 'clave_duplicada', detail: `Ya existe un tipo con la clave ${dto.clave}.` });
      }
      return tx.tipoDocumento.create({ data: { tenantId, ...dto } });
    });
  }

  /**
   * La `clave` no se puede cambiar: es lo que referencian
   * `cargos.tiposObligatorios` y los informes. Cambiarla rompería en silencio
   * la detección de documentación faltante, así que el esquema de edición la
   * omite y aquí no hay forma de colarla.
   */
  @Patch('tipos-documento/:id')
  @Requiere(PERMISOS.ADM_CONFIG)
  async editarTipo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(editarTipoDocumentoSchema)) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const tipo = await tx.tipoDocumento.findFirst({ where: { id } });
      if (!tipo) throw new NotFoundException({ code: 'tipo_inexistente', detail: 'Ese tipo de documento no existe.' });

      const actualizado = await tx.tipoDocumento.update({ where: { id }, data: dto });

      // Si cambiaron los días de aviso, las alertas pendientes se reprograman
      // contra la regla nueva. Sin esto, la configuración se vería aplicada en
      // pantalla y el worker seguiría avisando con la anterior.
      if (dto.diasAlerta) {
        await tx.alerta.updateMany({
          where: { documento: { tipoDocumentoId: id }, estado: 'PENDIENTE' },
          data: { estado: 'DESCARTADA' },
        });
        const docs = await tx.documento.findMany({
          where: { tipoDocumentoId: id, deletedAt: null, fechaVencimiento: { not: null } },
          select: { id: true, tenantId: true, fechaVencimiento: true },
          take: 20_000,
        });
        await tx.alerta.createMany({
          data: docs.flatMap((d) =>
            (dto.diasAlerta as number[]).map((dias) => {
              const f = new Date(d.fechaVencimiento!);
              f.setDate(f.getDate() - dias);
              return { tenantId: d.tenantId, documentoId: d.id, diasAntes: dias, fechaObjetivo: f };
            }),
          ),
          skipDuplicates: true,
        });
      }

      return actualizado;
    });
  }

  /**
   * Borrado físico, pero solo si el tipo no se usa: ni un documento archivado
   * bajo él ni un cargo que lo exija. Si se usa, se rechaza con la cuenta —
   * borrarlo dejaría documentos huérfanos o el informe de faltantes roto.
   */
  @Delete('tipos-documento/:id')
  @Requiere(PERMISOS.ADM_CONFIG)
  async eliminarTipo(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const tipo = await tx.tipoDocumento.findFirst({ where: { id } });
      if (!tipo) throw new NotFoundException({ code: 'tipo_inexistente', detail: 'Ese tipo de documento no existe.' });

      // Cuenta TODOS los documentos (incluidos los dados de baja): la fila
      // sigue existiendo y mantiene la clave foránea, así que el borrado físico
      // fallaría igual.
      const docs = await tx.documento.count({ where: { tipoDocumentoId: id } });
      if (docs > 0) {
        throw new ConflictException({
          code: 'tipo_en_uso',
          detail: `No se puede eliminar: hay ${docs} ${docs === 1 ? 'documento' : 'documentos'} de este tipo (incluye los dados de baja). Este catálogo no se puede vaciar hacia atrás.`,
        });
      }
      const cargos = await tx.cargo.count({ where: { tiposObligatorios: { has: tipo.clave } } });
      if (cargos > 0) {
        throw new ConflictException({
          code: 'tipo_obligatorio_en_cargo',
          detail: `No se puede eliminar: ${cargos} ${cargos === 1 ? 'cargo lo exige' : 'cargos lo exigen'} como obligatorio. Quítalo de esos cargos primero.`,
        });
      }

      await tx.tipoDocumento.delete({ where: { id } });
      return { id, ok: true };
    });
  }

  /** Los nombres son únicos por tenant; el índice lo garantiza, esto lo explica. */
  private async exigirNombreLibre(tx: any, entidad: 'instalacion' | 'cargo', nombre: string) {
    const existe = await tx[entidad].findFirst({ where: { nombre } });
    if (existe) {
      throw new ConflictException({
        code: 'nombre_duplicado',
        detail: `Ya existe ${entidad === 'cargo' ? 'un cargo' : 'una instalación'} con ese nombre.`,
      });
    }
  }
}
