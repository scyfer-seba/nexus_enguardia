import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AUDITORIA_REPO, type AuditoriaRepositorio, type AuditoriaConRequisitos, type FilaAuditoria, type AuditoriaDetalle, type RequisitoDetalle } from '../domain/puertos';
import { estadoRequisito, nivelPreparacion, type RequisitoConDocs } from '../domain/preparacion';
import type { ListarAuditoriasDTO } from '../../../../packages/domain/auditorias.schema';

/**
 * Lectura de auditorías. El estado de cada requisito y el nivel de preparación
 * se **calculan aquí** con las funciones puras del dominio a partir de los
 * documentos SGI vinculados; nunca se leen de una columna.
 */
@Injectable()
export class ConsultarAuditoriasUseCase {
  constructor(@Inject(AUDITORIA_REPO) private readonly repo: AuditoriaRepositorio) {}

  async listar(filtro: ListarAuditoriasDTO): Promise<{ filas: FilaAuditoria[] }> {
    const crudas = await this.repo.listar(filtro);
    return { filas: crudas.map((a) => this.resumen(a)) };
  }

  async detalle(id: string): Promise<AuditoriaDetalle> {
    const cruda = await this.repo.detalle(id);
    if (!cruda) throw new NotFoundException({ code: 'auditoria_inexistente', detail: 'La auditoría no existe.' });

    const detalle = cruda.requisitos.map((r) => this.requisitoDetalle(r, cruda.fecha));
    return {
      ...this.resumen(cruda),
      requisitosDetalle: detalle,
      // Plan de cierre: lo que falta, ordenado por criticidad descendente para
      // atacar primero lo que más pesa.
      planCierre: detalle
        .filter((d) => d.estado === 'PENDIENTE' || d.estado === 'NO_CONFORME')
        .sort((a, b) => b.criticidad - a.criticidad),
    };
  }

  private requisitoDetalle(
    r: AuditoriaConRequisitos['requisitos'][number],
    fechaAuditoria: Date,
  ): RequisitoDetalle {
    const entrada: RequisitoConDocs = {
      estadoManual: r.estadoManual,
      documentosEsperados: r.documentosEsperados,
      documentos: r.documentos.map((d) => ({
        estadoSgi: d.estadoSgi,
        aprobadoPorId: d.aprobadoPorId,
        fechaRevision: d.fechaRevision,
      })),
    };
    return {
      id: r.id,
      nombre: r.nombre,
      criticidad: r.criticidad,
      estadoManual: r.estadoManual,
      documentosEsperados: r.documentosEsperados,
      estado: estadoRequisito(entrada, fechaAuditoria),
      documentos: r.documentos.map((d) => ({
        id: d.id,
        codigo: d.codigo,
        titulo: d.titulo,
        estadoSgi: d.estadoSgi,
        aprobado: !!d.aprobadoPorId,
      })),
    };
  }

  private resumen(a: AuditoriaConRequisitos): FilaAuditoria {
    const estados = a.requisitos.map((r) => ({
      estado: estadoRequisito(
        {
          estadoManual: r.estadoManual,
          documentosEsperados: r.documentosEsperados,
          documentos: r.documentos.map((d) => ({
            estadoSgi: d.estadoSgi,
            aprobadoPorId: d.aprobadoPorId,
            fechaRevision: d.fechaRevision,
          })),
        },
        a.fecha,
      ),
      criticidad: r.criticidad,
    }));
    return {
      id: a.id,
      codigo: a.codigo,
      nombre: a.nombre,
      tipo: a.tipo,
      fecha: a.fecha,
      lugar: a.lugar,
      alcance: a.alcance,
      cerrada: a.cerrada,
      responsable: a.responsable,
      nivelPreparacion: nivelPreparacion(estados),
      requisitos: estados.length,
      noConformes: estados.filter((e) => e.estado === 'NO_CONFORME').length,
    };
  }
}
