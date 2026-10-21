import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { CORREO, type EnvioCorreo } from '../domain/puertos';

export interface Aviso {
  responsableEmail: string;
  responsableNombre: string;
  documentos: { nombre: string; trabajador: string; instalacion: string; vence: Date; diasAntes: number; critico: boolean }[];
}

/**
 * Worker diario de alertas.
 *
 * Tres decisiones que vienen de haber visto fallar la alternativa:
 *
 * 1. NO escribe estados. Solo lee la vista y marca las alertas como enviadas.
 *    El estado del documento sigue siendo derivado y correcto entre corridas.
 * 2. Agrupa por responsable en un digesto único. Un correo por documento
 *    convierte la bandeja de RR.HH. en ruido y se termina filtrando a spam,
 *    que es exactamente el fallo que el sistema debía evitar.
 * 3. Es idempotente. El índice único (documento, díasAntes, fechaObjetivo)
 *    más la marca `enviadaAt` permiten reejecutar el job tras una caída sin
 *    duplicar avisos.
 */
@Injectable()
export class EvaluarVencimientosUseCase {
  private readonly log = new Logger(EvaluarVencimientosUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CORREO) private readonly correo: EnvioCorreo,
  ) {}

  async ejecutar(tenantId: string, hoy = new Date()): Promise<{ avisos: number; documentos: number }> {
    return this.prisma.enTenant(async (tx) => {
      const pendientes = await tx.alerta.findMany({
        where: { estado: 'PENDIENTE', fechaObjetivo: { lte: hoy } },
        include: {
          documento: {
            include: {
              tipo: true,
              responsable: true,
              trabajador: { include: { instalacion: true } },
            },
          },
        },
        take: 5000,
      });

      // Un documento ya renovado o eliminado no genera aviso: se descarta.
      const vigentes = pendientes.filter(
        (a) => a.documento.deletedAt === null && a.documento.fechaVencimiento !== null,
      );

      const porResponsable = new Map<string, Aviso>();
      for (const a of vigentes) {
        const r = a.documento.responsable;
        if (!r?.email) continue;
        const grupo = porResponsable.get(r.id) ?? {
          responsableEmail: r.email,
          responsableNombre: r.nombre,
          documentos: [],
        };
        grupo.documentos.push({
          nombre: a.documento.tipo.nombre,
          trabajador: `${a.documento.trabajador.nombres} ${a.documento.trabajador.apellidos}`,
          instalacion: a.documento.trabajador.instalacion?.nombre ?? 'Sin instalación',
          vence: a.documento.fechaVencimiento!,
          diasAntes: a.diasAntes,
          critico: a.documento.tipo.critico,
        });
        porResponsable.set(r.id, grupo);
      }

      for (const aviso of porResponsable.values()) {
        // Lo crítico primero: es lo que impide que un guardia entre a turno.
        aviso.documentos.sort((x, y) => Number(y.critico) - Number(x.critico) || +x.vence - +y.vence);
        await this.correo.enviarDigesto(aviso);
      }

      await tx.alerta.updateMany({
        where: { id: { in: vigentes.map((a) => a.id) } },
        data: { estado: 'ENVIADA', enviadaAt: new Date() },
      });

      this.log.log(`Tenant ${tenantId}: ${porResponsable.size} digestos, ${vigentes.length} documentos`);
      return { avisos: porResponsable.size, documentos: vigentes.length };
    }, tenantId);
  }
}
