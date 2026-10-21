import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { PlantillaRepositorio, VersionPlantilla } from '../domain/puertos';
import type { DeclaracionVariable } from '../domain/generacion';

@Injectable()
export class PrismaPlantillaRepositorio implements PlantillaRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async listar() {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.plantilla.findMany({
        orderBy: { nombre: 'asc' },
        include: { versiones: { orderBy: { version: 'desc' }, select: { id: true, version: true, estado: true } } },
      });
      return filas.map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre, versiones: p.versiones }));
    });
  }

  async crear(datos: { id: string; codigo: string; nombre: string; tipoDocId: string }) {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant((tx) => tx.plantilla.create({ data: { ...datos, tenantId } }));
  }

  async porCodigo(codigo: string) {
    return this.prisma.enTenant((tx) => tx.plantilla.findFirst({ where: { codigo }, select: { id: true } }));
  }

  async siguienteVersion(plantillaId: string) {
    return this.prisma.enTenant(async (tx) => {
      const ultima = await tx.plantillaVersion.findFirst({
        where: { plantillaId },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      return (ultima?.version ?? 0) + 1;
    });
  }

  async agregarVersion(datos: {
    id: string;
    plantillaId: string;
    version: number;
    objectKeyDocx: string;
    variables: DeclaracionVariable[];
  }) {
    await this.prisma.enTenant((tx) =>
      tx.plantillaVersion.create({
        data: {
          id: datos.id,
          plantillaId: datos.plantillaId,
          version: datos.version,
          // La primera versión ya sirve para generar borradores: nace VIGENTE.
          estado: 'VIGENTE',
          objectKeyDocx: datos.objectKeyDocx,
          variables: datos.variables as unknown as Prisma.InputJsonValue,
        },
      }),
    );
  }

  async versionPorId(id: string): Promise<VersionPlantilla | null> {
    const v = await this.prisma.enTenant((tx) =>
      tx.plantillaVersion.findFirst({ where: { id }, include: { plantilla: true } }),
    );
    if (!v) return null;
    return {
      id: v.id,
      plantillaId: v.plantillaId,
      version: v.version,
      estado: v.estado,
      objectKeyDocx: v.objectKeyDocx,
      variables: (Array.isArray(v.variables) ? v.variables : []) as unknown as DeclaracionVariable[],
      plantilla: { id: v.plantilla.id, codigo: v.plantilla.codigo, nombre: v.plantilla.nombre },
    };
  }
}
