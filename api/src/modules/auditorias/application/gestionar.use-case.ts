import { Inject, Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AUDITORIA_REPO, type AuditoriaRepositorio } from '../domain/puertos';
import { DOCUMENTO_SGI_REPO, type DocumentoSgiRepositorio } from '../../sistema-gestion/domain/puertos';
import { contextoActual } from '../../../common/tenant/contexto';
import type { CrearAuditoriaDTO, CrearProcesoSgiDTO, FijarRequisitoDTO } from '../../../../packages/domain/auditorias.schema';

/**
 * Escrituras de auditorías: alta, requisitos y cierre. No hay invariantes de
 * dominio propias (el estado de un requisito se deriva, no se guarda), así que
 * viven en un caso de uso de aplicación en vez de una entidad.
 */
@Injectable()
export class GestionarAuditoriasUseCase {
  constructor(
    @Inject(AUDITORIA_REPO) private readonly repo: AuditoriaRepositorio,
    @Inject(DOCUMENTO_SGI_REPO) private readonly sgi: DocumentoSgiRepositorio,
  ) {}

  async crear(dto: CrearAuditoriaDTO) {
    const existe = await this.repo.porCodigo(dto.codigo);
    if (existe) {
      throw new ConflictException({ code: 'auditoria_duplicada', detail: `Ya existe una auditoría con el código ${dto.codigo}.` });
    }
    const id = randomUUID();
    await this.repo.crear({
      id,
      codigo: dto.codigo,
      nombre: dto.nombre,
      tipo: dto.tipo,
      fecha: dto.fecha,
      responsableId: dto.responsableId,
      lugar: dto.lugar,
      alcance: dto.alcance,
    });
    return { id, codigo: dto.codigo };
  }

  async fijarRequisito(auditoriaId: string, dto: FijarRequisitoDTO) {
    const auditoria = await this.repo.detalle(auditoriaId);
    if (!auditoria) throw new NotFoundException({ code: 'auditoria_inexistente', detail: 'La auditoría no existe.' });
    if (auditoria.cerrada) {
      throw new ConflictException({ code: 'auditoria_cerrada', detail: 'No se editan los requisitos de una auditoría cerrada.' });
    }
    return this.repo.fijarRequisito(auditoriaId, {
      id: dto.id,
      nombre: dto.nombre,
      criticidad: dto.criticidad,
      estadoManual: dto.estadoManual ?? null,
      documentosEsperados: dto.documentosEsperados,
      documentosSgi: dto.documentosSgi,
    });
  }

  /** Abiertas o cerradas. */
  async eliminar(id: string) {
    const auditoria = await this.repo.detalle(id);
    if (!auditoria) throw new NotFoundException({ code: 'auditoria_inexistente', detail: 'La auditoría no existe.' });
    await this.repo.eliminar(id);
    return { id, ok: true };
  }

  async cerrar(id: string) {
    const auditoria = await this.repo.detalle(id);
    if (!auditoria) throw new NotFoundException({ code: 'auditoria_inexistente', detail: 'La auditoría no existe.' });
    await this.repo.cerrar(id);
    return { id, cerrada: true };
  }

  /**
   * Proceso de auditoría: crea la auditoría y añade automáticamente un
   * requisito por cada documento del SGI en estado APROBADO. Luego se aprueban
   * uno a uno.
   */
  async crearProcesoSgi(dto: CrearProcesoSgiDTO) {
    const { usuarioId } = contextoActual();

    const existe = await this.repo.porCodigo(dto.codigo);
    if (existe) {
      throw new ConflictException({ code: 'auditoria_duplicada', detail: `Ya existe una auditoría con el código ${dto.codigo}.` });
    }

    const vigentes = await this.sgi.vigentes();
    if (vigentes.length === 0) {
      throw new ConflictException({
        code: 'sin_documentos_vigentes',
        detail: 'No hay documentos del SGI en estado APROBADO para auditar.',
      });
    }

    const id = randomUUID();
    await this.repo.crear({
      id,
      codigo: dto.codigo,
      nombre: dto.nombre,
      tipo: 'PROCESO_SGI',
      fecha: dto.fecha,
      responsableId: usuarioId,
    });

    for (const d of vigentes) {
      await this.repo.fijarRequisito(id, {
        nombre: `${d.codigo} v${d.version} — ${d.titulo}`,
        criticidad: 2,
        estadoManual: null,
        documentosEsperados: 1,
        documentosSgi: [d.id],
      });
    }

    return { id, codigo: dto.codigo, requisitos: vigentes.length };
  }

  async aprobarRequisito(auditoriaId: string, reqId: string) {
    const auditoria = await this.repo.detalle(auditoriaId);
    if (!auditoria) throw new NotFoundException({ code: 'auditoria_inexistente', detail: 'La auditoría no existe.' });
    if (auditoria.cerrada) {
      throw new ConflictException({ code: 'auditoria_cerrada', detail: 'La auditoría ya está cerrada.' });
    }
    if (!auditoria.requisitos.some((r) => r.id === reqId)) {
      throw new NotFoundException({ code: 'requisito_inexistente', detail: 'Ese requisito no pertenece a la auditoría.' });
    }
    await this.repo.aprobarRequisito(reqId);
    return { auditoriaId, reqId, estadoManual: 'COMPLETADO' };
  }
}
