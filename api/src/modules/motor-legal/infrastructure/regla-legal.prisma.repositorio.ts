import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { ReglaLegalRepositorio } from '../domain/puertos';
import type { ReglaLegal } from '../domain/motor-legal';

/**
 * Adaptador de persistencia del motor legal. RLS permite leer tanto la regla
 * del sistema (tenantId NULL) como la propia del tenant; escribir, solo la
 * propia (ver prisma/sql/02-modulos.sql).
 */
@Injectable()
export class PrismaReglaLegalRepositorio implements ReglaLegalRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async porCodigo(codigo: string): Promise<ReglaLegal[]> {
    const filas = await this.prisma.enTenant((tx) =>
      tx.reglaLegal.findMany({ where: { codigo }, orderBy: { vigenteDesde: 'asc' } }),
    );
    return filas.map(this.aDominio);
  }

  async listar(codigo?: string) {
    const filas = await this.prisma.enTenant((tx) =>
      tx.reglaLegal.findMany({
        where: codigo ? { codigo } : {},
        orderBy: [{ codigo: 'asc' }, { vigenteDesde: 'asc' }],
      }),
    );
    return filas.map((f) => ({ ...this.aDominio(f), aprobadaEn: f.aprobadaEn }));
  }

  async crear(datos: Parameters<ReglaLegalRepositorio['crear']>[0]): Promise<void> {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant((tx) =>
      tx.reglaLegal.create({
        data: {
          id: datos.id,
          tenantId,
          codigo: datos.codigo,
          valor: datos.valor as Prisma.InputJsonValue,
          vigenteDesde: datos.vigenteDesde,
          vigenteHasta: datos.vigenteHasta,
          referenciaLegal: datos.referenciaLegal,
          requiereRevision: true,
        },
      }),
    );
  }

  async porId(id: string) {
    const f = await this.prisma.enTenant((tx) => tx.reglaLegal.findFirst({ where: { id } }));
    return f ? { ...this.aDominio(f), aprobadaEn: f.aprobadaEn } : null;
  }

  async aprobar(id: string, aprobadaPorId: string) {
    await this.prisma.enTenant((tx) =>
      tx.reglaLegal.update({
        where: { id },
        data: { requiereRevision: false, aprobadaPorId, aprobadaEn: new Date() },
      }),
    );
  }

  private aDominio = (f: any): ReglaLegal => ({
    id: f.id,
    tenantId: f.tenantId,
    codigo: f.codigo,
    valor: f.valor,
    vigenteDesde: f.vigenteDesde,
    vigenteHasta: f.vigenteHasta,
    requiereRevision: f.requiereRevision,
    referenciaLegal: f.referenciaLegal,
  });
}
