import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { GeneratedDocumentRepositorio } from '../domain/puertos';

@Injectable()
export class PrismaGeneradoRepositorio implements GeneratedDocumentRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async crear(datos: Parameters<GeneratedDocumentRepositorio['crear']>[0]) {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant((tx) =>
      tx.generatedDocument.create({
        data: {
          id: datos.id,
          tenantId,
          templateVersionId: datos.templateVersionId,
          trabajadorId: datos.trabajadorId,
          datosUsados: datos.datosUsados as Prisma.InputJsonValue,
          reglasAplicadas: datos.reglasAplicadas as Prisma.InputJsonValue,
          estado: datos.estado,
          objectKeyDocx: datos.objectKeyDocx,
        },
      }),
    );
  }

  async porId(id: string) {
    return this.prisma.enTenant((tx) =>
      tx.generatedDocument.findFirst({
        where: { id },
        select: { id: true, estado: true, objectKeyDocx: true, datosUsados: true, reglasAplicadas: true },
      }),
    );
  }

  async marcarEmitido(id: string, emitidoPorId: string) {
    await this.prisma.enTenant((tx) =>
      tx.generatedDocument.update({
        where: { id },
        data: { estado: 'EMITIDO', emitidoEn: new Date(), emitidoPorId },
      }),
    );
  }

  async listar(trabajadorId?: string) {
    return this.prisma.enTenant((tx) =>
      tx.generatedDocument.findMany({
        where: trabajadorId ? { trabajadorId } : {},
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { id: true, estado: true, trabajadorId: true, emitidoEn: true, createdAt: true },
      }),
    );
  }

  /** Datos del trabajador que las plantillas pueden referenciar como `employee.*`. */
  async datosTrabajador(trabajadorId: string): Promise<Record<string, unknown> | null> {
    const { tenantId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      const t = await tx.trabajador.findFirst({
        where: { id: trabajadorId, deletedAt: null },
        include: { cargo: true, instalacion: true },
      });
      if (!t) return null;
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { nombre: true, rut: true, config: true } });
      const emp = ((tenant?.config as any)?.empresa) ?? {};
      return {
        company: {
          razonSocial: emp.nombre || tenant?.nombre || '',
          rut: emp.rut || tenant?.rut || '',
          representante: emp.representante || '',
          representanteRut: emp.representanteRut || '',
          giro: emp.giro || '',
        },
        employee: {
          rut: t.rut,
          nombres: t.nombres,
          apellidos: t.apellidos,
          nombreCompleto: `${t.nombres} ${t.apellidos}`,
          email: t.email ?? '',
          telefono: t.telefono ?? '',
          direccion: t.direccion ?? '',
          comuna: t.comuna ?? '',
          afp: t.afp ?? '',
          salud: t.salud ?? '',
          fechaIngreso: t.fechaIngreso?.toISOString().slice(0, 10) ?? '',
          cargo: t.cargo?.nombre ?? '',
          instalacion: t.instalacion?.nombre ?? '',
        },
        contract: {
          cargo: t.cargo?.nombre ?? '',
        },
      };
    });
  }
}
