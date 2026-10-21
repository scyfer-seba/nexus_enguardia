import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { FilaPronexo, PronexoRepositorio, ResumenPronexo } from '../domain/puertos';
import type { ActualizarPronexoDTO, CrearPronexoDTO, ListarPronexoDTO } from '../../../../packages/domain/documentos.schema';

/** Categoría que agrupa el sheet "Prevención de Riesgos" del reporte exportable. */
export const CATEGORIA_PREVENCION = 'Prevención de Riesgos';

@Injectable()
export class PrismaPronexoRepositorio implements PronexoRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  private aFila(r: { id: string; persona: string; documento: string; categoria: string; estado: string; fechaLimite: Date | null; observacion: string | null }): FilaPronexo {
    return {
      id: r.id,
      persona: r.persona,
      documento: r.documento,
      categoria: r.categoria,
      estado: r.estado as FilaPronexo['estado'],
      fechaLimite: r.fechaLimite,
      observacion: r.observacion,
    };
  }

  async listar(f: ListarPronexoDTO): Promise<FilaPronexo[]> {
    const where: Record<string, unknown> = { deletedAt: null };
    if (f.categoria) where.categoria = f.categoria;
    if (f.estado) where.estado = f.estado;
    else if (f.soloPendientes) where.estado = { not: 'CARGADO' };
    if (f.q) {
      where.OR = [
        { persona: { contains: f.q, mode: 'insensitive' } },
        { documento: { contains: f.q, mode: 'insensitive' } },
      ];
    }

    const filas = await this.prisma.enTenant((tx) =>
      tx.pronexoItem.findMany({
        where,
        orderBy: [{ fechaLimite: { sort: 'asc', nulls: 'last' } }, { persona: 'asc' }],
        take: 5000,
      }),
    );
    return filas.map((r) => this.aFila(r));
  }

  async resumen(): Promise<ResumenPronexo> {
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    return this.prisma.enTenant(async (tx) => {
      const base = { deletedAt: null, estado: { not: 'CARGADO' } } as const;
      const [totalPendientes, pendientesRRHH, pendientesPrevencion, vencidosSinCargar] = await Promise.all([
        tx.pronexoItem.count({ where: base }),
        tx.pronexoItem.count({ where: { ...base, categoria: { not: CATEGORIA_PREVENCION } } }),
        tx.pronexoItem.count({ where: { ...base, categoria: CATEGORIA_PREVENCION } }),
        tx.pronexoItem.count({ where: { ...base, fechaLimite: { lt: hoy } } }),
      ]);
      return { totalPendientes, pendientesRRHH, pendientesPrevencion, vencidosSinCargar };
    });
  }

  async crear(dto: CrearPronexoDTO, creadoPorId: string): Promise<FilaPronexo> {
    const { tenantId } = contextoActual();
    const fila = await this.prisma.enTenant((tx) =>
      tx.pronexoItem.create({
        data: {
          tenantId,
          persona: dto.persona,
          documento: dto.documento,
          categoria: dto.categoria,
          fechaLimite: dto.fechaLimite ?? null,
          observacion: dto.observacion ?? null,
          creadoPorId,
        },
      }),
    );
    return this.aFila(fila);
  }

  async actualizarEstado(id: string, dto: ActualizarPronexoDTO): Promise<void> {
    const { count } = await this.prisma.enTenant((tx) =>
      tx.pronexoItem.updateMany({
        where: { id, deletedAt: null },
        data: { estado: dto.estado, fechaLimite: dto.fechaLimite ?? null, observacion: dto.observacion ?? null },
      }),
    );
    if (!count) throw new NotFoundException({ code: 'pronexo_inexistente', detail: 'Ese ítem no existe.' });
  }

  async eliminar(id: string): Promise<void> {
    const { count } = await this.prisma.enTenant((tx) =>
      tx.pronexoItem.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } }),
    );
    if (!count) throw new NotFoundException({ code: 'pronexo_inexistente', detail: 'Ese ítem no existe.' });
  }
}

export { EstadoPronexo } from '../../../../packages/domain/documentos.schema';
