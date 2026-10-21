import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DOCUMENTO_SGI_REPO, type DocumentoSgiRepositorio } from '../domain/puertos';
import { ALMACEN_SGI, type AlmacenSgi } from '../infrastructure/sgi.almacen';
import { contextoActual } from '../../../common/tenant/contexto';
import type { AdjuntarArchivoSgiDTO } from '../../../../packages/domain/sgi.schema';

/**
 * Adjuntar / reemplazar el archivo de un documento SGI. Un archivo por
 * documento: la clave no lleva versión, así que subir de nuevo sobrescribe.
 */
@Injectable()
export class ArchivoSgiUseCase {
  constructor(
    @Inject(DOCUMENTO_SGI_REPO) private readonly repo: DocumentoSgiRepositorio,
    @Inject(ALMACEN_SGI) private readonly almacen: AlmacenSgi,
  ) {}

  async adjuntar(id: string, dto: AdjuntarArchivoSgiDTO) {
    const { tenantId } = contextoActual();
    const doc = await this.repo.porId(id);
    if (!doc) throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });

    const contenido = Buffer.from(dto.base64, 'base64');
    const clave = `${tenantId}/sgi/${id}`;
    await this.almacen.guardar(clave, contenido, dto.mime);
    await this.repo.adjuntarArchivo(id, { objectKey: clave, nombre: dto.nombre, mime: dto.mime });
    return { id, nombreArchivo: dto.nombre, tamanoBytes: contenido.length };
  }

  /** Solo BORRADOR u OBSOLETO: un documento vigente o en circuito se obsoleta, no se borra. */
  async eliminar(id: string) {
    const doc = await this.repo.porId(id);
    if (!doc) throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    if (doc.estado !== 'BORRADOR' && doc.estado !== 'OBSOLETO') {
      throw new ConflictException({ code: 'estado_no_eliminable', detail: 'Solo se pueden eliminar documentos en Borrador u Obsoletos. Pásalo a obsoleto primero.' });
    }
    const a = await this.repo.archivoDe(id);
    if ((await this.repo.eliminar(id)) === 'en_auditoria') {
      throw new ConflictException({ code: 'en_auditoria', detail: 'No se puede eliminar: es evidencia de un requisito de auditoría.' });
    }
    if (a) await this.almacen.eliminar(a.objectKey).catch(() => {});
    return { id, ok: true };
  }

  async contenido(id: string) {
    const a = await this.repo.archivoDe(id);
    if (!a) throw new NotFoundException({ code: 'sin_archivo', detail: 'Este documento no tiene archivo cargado.' });
    return { buffer: await this.almacen.leer(a.objectKey), mime: a.mime, nombre: a.nombre };
  }

  async descargar(id: string) {
    const a = await this.repo.archivoDe(id);
    if (!a) throw new NotFoundException({ code: 'sin_archivo', detail: 'Este documento no tiene archivo cargado.' });
    return { url: await this.almacen.urlDeDescarga(a.objectKey, a.nombre) };
  }
}
