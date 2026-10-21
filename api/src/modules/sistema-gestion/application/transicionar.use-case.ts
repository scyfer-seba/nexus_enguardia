import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DOCUMENTO_SGI_REPO, type DocumentoSgiRepositorio } from '../domain/puertos';
import { contextoActual } from '../../../common/tenant/contexto';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import type { EstadoSgi } from '../../../../packages/domain/sgi.schema';

/**
 * Cambia el estado de un documento SGI. La legalidad de la transición y sus
 * precondiciones (segregación de funciones, aprobación previa, terminalidad de
 * OBSOLETO) las decide la entidad; aquí solo se carga, se aplica y se guarda.
 */
@Injectable()
export class TransicionarUseCase {
  constructor(@Inject(DOCUMENTO_SGI_REPO) private readonly repo: DocumentoSgiRepositorio) {}

  async ejecutar(id: string, destino: EstadoSgi) {
    const { usuarioId, permisos } = contextoActual();

    const doc = await this.repo.porId(id);
    if (!doc) {
      throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    }

    // El administrador (adm.config) puede aprobar aunque haya elaborado el
    // documento; el resto de roles siguen sujetos a la segregación de funciones.
    const esAdministrador = permisos.has(PERMISOS.ADM_CONFIG);

    // Lanza ErrorDominio (→ 422) si la transición viola una regla del SGI.
    doc.transicionar(destino, usuarioId, new Date(), esAdministrador);

    await this.repo.guardar(doc);
    return {
      id: doc.id,
      estado: doc.estado,
      aprobadoPorId: doc.aprobadoPorId,
      fechaAprobacion: doc.fechaAprobacion,
      fechaRevision: doc.fechaRevision,
    };
  }
}
