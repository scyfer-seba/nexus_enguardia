import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { cambiarClaveUsuarioSchema, crearUsuarioSchema, editarUsuarioSchema } from '../../../packages/domain/administracion.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';

@Controller('v1/usuarios')
@UseGuards(PermisosGuard)
export class UsuariosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Requiere(PERMISOS.ADM_USUARIOS)
  async listar() {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.usuario.findMany({
        where: { deletedAt: null },
        orderBy: { nombre: 'asc' },
        select: {
          id: true, nombre: true, email: true, activo: true, ultimoAcceso: true,
          bloqueadoHasta: true, rolId: true, rol: { select: { nombre: true } },
        },
      });
      return {
        filas: filas.map(({ rol, ...u }) => ({ ...u, rol: rol.nombre })),
      };
    });
  }

  /**
   * Alta de usuario.
   *
   * El administrador fija la contraseña al invitar. Si no la indica, se genera
   * una y se devuelve UNA sola vez en la respuesta (nunca se guarda en claro ni
   * se envía por ningún canal: se entrega en mano). Se puede cambiar después
   * con `POST :id/clave`.
   */
  @Post()
  @Requiere(PERMISOS.ADM_USUARIOS)
  async crear(@Body(new ZodPipe(crearUsuarioSchema)) dto: any) {
    const { tenantId } = contextoActual();

    return this.prisma.enTenant(async (tx) => {
      const existe = await tx.usuario.findFirst({ where: { email: dto.email } });
      if (existe) {
        throw new ConflictException({ code: 'email_duplicado', detail: 'Ya hay una cuenta con ese correo.' });
      }
      const rol = await tx.rol.findFirst({ where: { id: dto.rolId } });
      if (!rol) throw new NotFoundException({ code: 'rol_inexistente', detail: 'Ese rol no existe.' });

      const clave: string = dto.password ?? randomBytes(9).toString('base64url');
      const u = await tx.usuario.create({
        data: {
          tenantId,
          nombre: dto.nombre,
          email: dto.email,
          rolId: dto.rolId,
          passwordHash: await hash(clave),
        },
        select: { id: true, nombre: true, email: true },
      });

      return { ...u, rol: rol.nombre, password: clave, generada: !dto.password };
    });
  }

  /**
   * Cambiar la contraseña de un usuario. Solo el administrador; no hay
   * autoservicio todavía. Limpia el bloqueo por intentos fallidos.
   */
  @Post(':id/clave')
  @Requiere(PERMISOS.ADM_USUARIOS)
  async cambiarClave(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cambiarClaveUsuarioSchema)) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const u = await tx.usuario.findFirst({ where: { id, deletedAt: null }, select: { id: true, nombre: true } });
      if (!u) throw new NotFoundException({ code: 'usuario_inexistente', detail: 'Ese usuario no existe.' });
      await tx.usuario.update({
        where: { id },
        data: { passwordHash: await hash(dto.password), intentosFallidos: 0, bloqueadoHasta: null },
      });
      return { id, nombre: u.nombre, ok: true };
    });
  }

  /**
   * Cambia nombre, rol o acceso. Suspender es `activo = false`, no borrar: la
   * bitácora conserva referencias a este usuario durante años.
   */
  @Patch(':id')
  @Requiere(PERMISOS.ADM_USUARIOS)
  async editar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(editarUsuarioSchema)) dto: any,
  ) {
    const { usuarioId } = contextoActual();

    return this.prisma.enTenant(async (tx) => {
      const u = await tx.usuario.findFirst({ where: { id, deletedAt: null }, include: { rol: true } });
      if (!u) throw new NotFoundException({ code: 'usuario_inexistente', detail: 'Ese usuario no existe.' });

      // Nadie se deja fuera a sí mismo por accidente.
      if (id === usuarioId && dto.activo === false) {
        throw new ConflictException({
          code: 'autosuspension',
          detail: 'No puedes suspender tu propia cuenta. Pídeselo a otro administrador.',
        });
      }
      // Y no se puede dejar la instalación sin ningún administrador activo.
      if (u.rol.sistema && (dto.activo === false || (dto.rolId && dto.rolId !== u.rolId))) {
        const otros = await tx.usuario.count({
          where: { rolId: u.rolId, activo: true, deletedAt: null, id: { not: id } },
        });
        if (otros === 0) {
          throw new ConflictException({
            code: 'ultimo_administrador',
            detail: 'Es el último administrador activo. Designa otro antes de cambiarlo.',
          });
        }
      }

      const actualizado = await tx.usuario.update({
        where: { id },
        data: {
          ...(dto.nombre ? { nombre: dto.nombre } : {}),
          ...(dto.rolId ? { rolId: dto.rolId } : {}),
          ...(dto.activo === undefined ? {} : { activo: dto.activo, intentosFallidos: 0, bloqueadoHasta: null }),
        },
        select: { id: true, nombre: true, email: true, activo: true, rol: { select: { nombre: true } } },
      });
      return { ...actualizado, rol: actualizado.rol.nombre };
    });
  }
}
