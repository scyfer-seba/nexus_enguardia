import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { AuditoriaRepositorio, AuditoriaConRequisitos } from '../domain/puertos';
import type { ListarAuditoriasDTO } from '../../../../packages/domain/auditorias.schema';

const incluirRequisitos = {
  requisitos: {
    orderBy: { criticidad: 'desc' as const },
    include: {
      documentos: {
        include: {
          documento: {
            select: { id: true, codigo: true, titulo: true, estado: true, aprobadoPorId: true, fechaRevision: true },
          },
        },
      },
    },
  },
};

@Injectable()
export class PrismaAuditoriaRepositorio implements AuditoriaRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async crear(datos: Parameters<AuditoriaRepositorio['crear']>[0]): Promise<void> {
    const { tenantId } = contextoActual();
    await this.prisma.enTenant((tx) =>
      tx.auditoria.create({
        data: {
          id: datos.id,
          tenantId,
          codigo: datos.codigo,
          nombre: datos.nombre,
          tipo: datos.tipo,
          fecha: datos.fecha,
          responsableId: datos.responsableId,
          lugar: datos.lugar ?? null,
          alcance: datos.alcance ?? null,
        },
      }),
    );
  }

  async porCodigo(codigo: string) {
    return this.prisma.enTenant((tx) => tx.auditoria.findFirst({ where: { codigo }, select: { id: true } }));
  }

  async listar(f: ListarAuditoriasDTO): Promise<AuditoriaConRequisitos[]> {
    return this.prisma.enTenant(async (tx) => {
      const filas = await tx.auditoria.findMany({
        where: { cerrada: f.cerrada, tipo: f.tipo },
        orderBy: { fecha: 'asc' },
        take: f.limite,
        include: incluirRequisitos,
      });
      return this.armar(tx, filas);
    });
  }

  async detalle(id: string): Promise<AuditoriaConRequisitos | null> {
    return this.prisma.enTenant(async (tx) => {
      const fila = await tx.auditoria.findFirst({ where: { id }, include: incluirRequisitos });
      if (!fila) return null;
      const [armada] = await this.armar(tx, [fila]);
      return armada;
    });
  }

  private async armar(tx: any, filas: any[]): Promise<AuditoriaConRequisitos[]> {
    const respIds = [...new Set(filas.map((a) => a.responsableId))];
    const usuarios = respIds.length
      ? await tx.usuario.findMany({ where: { id: { in: respIds } }, select: { id: true, nombre: true } })
      : [];
    const nombreDe = new Map<string, string>(usuarios.map((u: any) => [u.id, u.nombre]));

    return filas.map((a) => ({
      id: a.id,
      codigo: a.codigo,
      nombre: a.nombre,
      tipo: a.tipo,
      fecha: a.fecha,
      lugar: a.lugar,
      alcance: a.alcance,
      cerrada: a.cerrada,
      responsable: nombreDe.get(a.responsableId) ?? null,
      requisitos: a.requisitos.map((r: any) => ({
        id: r.id,
        nombre: r.nombre,
        criticidad: r.criticidad,
        estadoManual: r.estadoManual,
        documentosEsperados: r.documentosEsperados,
        documentos: r.documentos.map((rd: any) => ({
          id: rd.documento.id,
          codigo: rd.documento.codigo,
          titulo: rd.documento.titulo,
          estadoSgi: rd.documento.estado,
          aprobadoPorId: rd.documento.aprobadoPorId,
          fechaRevision: rd.documento.fechaRevision,
        })),
      })),
    }));
  }

  async fijarRequisito(
    auditoriaId: string,
    req: Parameters<AuditoriaRepositorio['fijarRequisito']>[1],
  ): Promise<{ id: string }> {
    return this.prisma.enTenant(async (tx) => {
      const datos = {
        nombre: req.nombre,
        criticidad: req.criticidad,
        estadoManual: req.estadoManual,
        documentosEsperados: req.documentosEsperados,
      };
      const requisito = req.id
        ? await tx.requisitoAuditoria.update({ where: { id: req.id }, data: datos })
        : await tx.requisitoAuditoria.create({ data: { auditoriaId, ...datos } });

      // Se reemplaza el conjunto entero de documentos vinculados, no un diff.
      await tx.requisitoAuditoriaDocumento.deleteMany({ where: { requisitoId: requisito.id } });
      if (req.documentosSgi.length) {
        await tx.requisitoAuditoriaDocumento.createMany({
          data: req.documentosSgi.map((documentoSgiId) => ({ requisitoId: requisito.id, documentoSgiId })),
          skipDuplicates: true,
        });
      }
      return { id: requisito.id };
    });
  }

  async cerrar(id: string): Promise<void> {
    await this.prisma.enTenant((tx) => tx.auditoria.update({ where: { id }, data: { cerrada: true } }));
  }

  async eliminar(id: string): Promise<void> {
    await this.prisma.enTenant(async (tx) => {
      await tx.requisitoAuditoriaDocumento.deleteMany({ where: { requisito: { auditoriaId: id } } });
      await tx.requisitoAuditoria.deleteMany({ where: { auditoriaId: id } });
      await tx.auditoria.delete({ where: { id } });
    });
  }

  async aprobarRequisito(reqId: string): Promise<void> {
    await this.prisma.enTenant((tx) =>
      tx.requisitoAuditoria.update({ where: { id: reqId }, data: { estadoManual: 'COMPLETADO' } }),
    );
  }
}
