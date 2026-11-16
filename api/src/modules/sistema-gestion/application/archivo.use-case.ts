import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DOCUMENTO_SGI_REPO, type DocumentoSgiRepositorio } from '../domain/puertos';
import { ALMACEN_SGI, type AlmacenSgi } from '../infrastructure/sgi.almacen';
import { contextoActual } from '../../../common/tenant/contexto';
import { nombreDeDescarga } from '../domain/documento-sgi';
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
    // Un archivo nuevo invalida la copia previa a la firma: restaurarla devolvería una versión vieja.
    await this.almacen.eliminar(`${clave}.sin-firma`).catch(() => {});
    await this.repo.adjuntarArchivo(id, { objectKey: clave, nombre: dto.nombre, mime: dto.mime });
    return { id, nombreArchivo: dto.nombre, tamanoBytes: contenido.length };
  }

  /** Solo EN_PROCESO: uno para firma o aprobado se devuelve a En proceso antes de borrarlo. */
  async eliminar(id: string) {
    const doc = await this.repo.porId(id);
    if (!doc) throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    if (doc.estado !== 'EN_PROCESO') {
      throw new ConflictException({ code: 'estado_no_eliminable', detail: 'Solo se pueden eliminar documentos En proceso. Devuélvelo a En proceso primero.' });
    }
    const a = await this.repo.archivoDe(id);
    if ((await this.repo.eliminar(id)) === 'en_auditoria') {
      throw new ConflictException({ code: 'en_auditoria', detail: 'No se puede eliminar: es evidencia de un requisito de auditoría.' });
    }
    if (a) {
      await this.almacen.eliminar(a.objectKey).catch(() => {});
      await this.almacen.eliminar(`${a.objectKey}.sin-firma`).catch(() => {}); // copia previa a la firma, si la hay
    }
    return { id, ok: true };
  }

  async contenido(id: string) {
    const a = await this.repo.archivoDe(id);
    if (!a) throw new NotFoundException({ code: 'sin_archivo', detail: 'Este documento no tiene archivo cargado.' });
    return { buffer: await this.almacen.leer(a.objectKey), mime: a.mime, nombre: await this.nombreDe(id, a.nombre) };
  }

  async descargar(id: string) {
    const a = await this.repo.archivoDe(id);
    if (!a) throw new NotFoundException({ code: 'sin_archivo', detail: 'Este documento no tiene archivo cargado.' });
    return { url: await this.almacen.urlDeDescarga(a.objectKey, await this.nombreDe(id, a.nombre)) };
  }

  /** «CÓDIGO - Título.ext» en vez del nombre del archivo original. */
  private async nombreDe(id: string, original: string) {
    const doc = await this.repo.porId(id);
    return doc ? nombreDeDescarga(doc.codigo, doc.titulo, original) : original;
  }
}
