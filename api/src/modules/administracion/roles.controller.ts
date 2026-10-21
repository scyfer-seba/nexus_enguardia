import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { permisosDeRolSchema, rolSchema } from '../../../packages/domain/administracion.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';

/**
 * Roles y matriz de permisos.
 *
 * La matriz que mostraba la pantalla estaba escrita a mano en el frontend y
 * no correspondía necesariamente con lo que el servidor evaluaba. Aquí la
 * fuente de verdad es una sola: `rol_permisos`, la misma tabla que lee el
 * login para armar el token.
 */
@Controller('v1/roles')
@UseGuards(PermisosGuard)
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Requiere(PERMISOS.ADM_ROLES)
  async listar() {
    return this.prisma.enTenant(async (tx) => {
      const [roles, catalogo] = await Promise.all([
        tx.rol.findMany({
          orderBy: { nombre: 'asc' },
          include: {
            permisos: { select: { permiso: { select: { clave: true } } } },
            _count: { select: { usuarios: true } },
          },
        }),
        tx.permiso.findMany({ orderBy: [{ grupo: 'asc' }, { nombre: 'asc' }] }),
      ]);

      return {
        roles: roles.map((r) => ({
          id: r.id,
          nombre: r.nombre,
          descripcion: r.descripcion,
          sistema: r.sistema,
          usuarios: r._count.usuarios,
          permisos: r.permisos.map((p) => p.permiso.clave),
        })),
        // Agrupado como lo pinta la pantalla, para que la interfaz no tenga
        // que conocer a qué grupo pertenece cada clave.
        permisos: Object.values(
          catalogo.reduce<Record<string, { grupo: string; claves: { clave: string; nombre: string }[] }>>((acc, p) => {
            (acc[p.grupo] ??= { grupo: p.grupo, claves: [] }).claves.push({ clave: p.clave, nombre: p.nombre });
            return acc;
          }, {}),
        ),
      };
    });
  }

  @Post()
  @Requiere(PERMISOS.ADM_ROLES)
  async crear(@Body(new ZodPipe(rolSchema)) dto: any) {
    const { tenantId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      const existe = await tx.rol.findFirst({ where: { nombre: dto.nombre } });
      if (existe) throw new ConflictException({ code: 'rol_duplicado', detail: 'Ya existe un rol con ese nombre.' });
      const r = await tx.rol.create({ data: { tenantId, nombre: dto.nombre, descripcion: dto.descripcion } });
      return { id: r.id, nombre: r.nombre };
    });
  }

  /**
   * Reemplaza el conjunto completo de permisos del rol.
   *
   * Se envía el conjunto entero y no un diff: dos administradores editando la
   * matriz a la vez no pueden dejarla en un estado que ninguno de los dos
   * quiso. El rol de sistema no se toca — perder `adm.roles` en el único rol
   * que puede editarlo dejaría la instalación sin salida.
   */
  @Put(':id/permisos')
  @Requiere(PERMISOS.ADM_ROLES)
  async fijarPermisos(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(permisosDeRolSchema)) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const rol = await tx.rol.findFirst({ where: { id } });
      if (!rol) throw new NotFoundException({ code: 'rol_inexistente', detail: 'Ese rol no existe.' });
      if (rol.sistema) {
        throw new ConflictException({
          code: 'rol_de_sistema',
          detail: 'El rol Administrador no puede perder permisos.',
        });
      }

      const permisos = await tx.permiso.findMany({ where: { clave: { in: dto.permisos } } });
      const desconocidas = dto.permisos.filter((c: string) => !permisos.some((p) => p.clave === c));
      if (desconocidas.length) {
        throw new ConflictException({
          code: 'permiso_desconocido',
          detail: `Permisos que no existen: ${desconocidas.join(', ')}.`,
        });
      }

      await tx.rolPermiso.deleteMany({ where: { rolId: id } });
      await tx.rolPermiso.createMany({
        data: permisos.map((p) => ({ rolId: id, permisoId: p.id })),
        skipDuplicates: true,
      });

      // Los tokens ya emitidos llevan los permisos dentro y viven 15 minutos:
      // el cambio se hace efectivo en la próxima renovación, no al instante.
      return { id, permisos: permisos.map((p) => p.clave), efectivoEn: 'la próxima sesión o en 15 minutos' };
    });
  }
}
