import { Controller, Get, UseGuards } from '@nestjs/common';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Catálogos que la interfaz necesita para poblar selectores y filtros.
 *
 * Son consultas de lectura sin reglas de negocio, así que van directo contra
 * el repositorio: envolverlas en casos de uso agregaría capas sin agregar
 * nada. La arquitectura limpia protege la lógica de dominio, no los SELECT.
 */
@Controller('v1/catalogos')
@UseGuards(PermisosGuard)
export class CatalogosController {
  constructor(private readonly prisma: PrismaService) {}

  /** Todo en una llamada: la interfaz los pide juntos al arrancar. */
  @Get()
  @Requiere(PERMISOS.PERSONAL_VER)
  async todos() {
    return this.prisma.enTenant(async (tx) => {
      const [instalaciones, cargos, tipos, usuarios] = await Promise.all([
        tx.instalacion.findMany({
          where: { deletedAt: null },
          orderBy: { nombre: 'asc' },
          select: { id: true, nombre: true, cliente: true, comuna: true, direccion: true, turnos: true, administrativa: true },
        }),
        tx.cargo.findMany({
          orderBy: { nombre: 'asc' },
          select: {
            id: true, nombre: true, familia: true, requiereOs10: true,
            tiposObligatorios: true,
          },
        }),
        tx.tipoDocumento.findMany({
          where: { activo: true },
          orderBy: { nombre: 'asc' },
          select: {
            id: true, clave: true, nombre: true, categoria: true,
            requiereVencimiento: true, vencimientoOpcional: true, critico: true, diasAlerta: true,
            instalacionesSolicitan: true,
          },
        }),
        tx.usuario.findMany({
          where: { deletedAt: null },
          orderBy: { nombre: 'asc' },
          select: { id: true, nombre: true, email: true, activo: true, ultimoAcceso: true, rol: { select: { nombre: true } } },
        }),
      ]);

      return {
        instalaciones,
        cargos,
        tipos,
        usuarios: usuarios.map(({ rol, ...u }) => ({ ...u, rol: rol.nombre })),
      };
    });
  }
}
