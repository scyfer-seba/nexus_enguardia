import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { ProcesoSgiRepositorio } from '../domain/puertos';

@Injectable()
export class PrismaProcesoSgiRepositorio implements ProcesoSgiRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async listar() {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.procesoSgi.findMany({
        orderBy: { codigo: 'asc' },
        include: { _count: { select: { docs: true } } },
      });
      return filas.map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, documentos: p._count.docs }));
    });
  }

  async porId(id: string) {
    return this.prisma.enTenant((tx) =>
      tx.procesoSgi.findFirst({ where: { id }, select: { id: true, codigo: true, nombre: true } }),
    );
  }

  async porCodigo(codigo: string) {
    return this.prisma.enTenant((tx) =>
      tx.procesoSgi.findFirst({ where: { codigo }, select: { id: true } }),
    );
  }

  async crear(datos: { id: string; codigo: string; nombre: string }) {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant((tx) =>
      tx.procesoSgi.create({ data: { id: datos.id, tenantId, codigo: datos.codigo, nombre: datos.nombre } }),
    );
  }

  async renombrar(id: string, nombre: string) {
    const r = await this.prisma.enTenant((tx) => tx.procesoSgi.updateMany({ where: { id }, data: { nombre } }));
    return r.count > 0;
  }

  async eliminarSiVacio(id: string) {
    return this.prisma.enTenant(async (tx) => {
      const p = await tx.procesoSgi.findFirst({ where: { id }, include: { _count: { select: { docs: true } } } });
      if (!p) return 'inexistente' as const;
      if (p._count.docs > 0) return 'con_documentos' as const;
      await tx.procesoSgi.delete({ where: { id } });
      return 'eliminado' as const;
    });
  }
}
