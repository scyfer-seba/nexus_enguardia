import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { contextoActual } from '../../../common/tenant/contexto';
import { STORAGE, type AlmacenArchivos } from '../domain/puertos';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { EXTENSION_POR_MIME, PERMISOS, TIPOS_SENSIBLES } from '../../../../packages/domain/documentos.schema';

/** Documento de salud sin permiso DOC_SENSIBLE → 403. */
export function exigirSensible(clave: string) {
  if (TIPOS_SENSIBLES.includes(clave) && !contextoActual().permisos.has(PERMISOS.DOC_SENSIBLE)) {
    throw new ForbiddenException({ code: 'documento_sensible', detail: 'Es un documento de salud: tu rol no tiene permiso para abrirlo.' });
  }
}

/**
 * Devuelve una URL firmada de vida corta para una versión concreta.
 * Por omisión, la vigente. Cada llamada queda en la bitácora: en una
 * fiscalización o un juicio laboral importa saber quién obtuvo qué archivo.
 */
@Injectable()
export class ObtenerDescargaUseCase {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: AlmacenArchivos,
  ) {}

  /** Bytes de una versión para la vista previa dentro del navegador. */
  async contenido(documentoId: string, version?: number) {
    const v = await this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({
        where: { id: documentoId, deletedAt: null },
        include: { versiones: { orderBy: { version: 'desc' } }, tipo: true },
      });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });
      exigirSensible(doc.tipo.clave);
      const x = version ? doc.versiones.find((y) => y.version === version) : doc.versiones[0];
      if (!x) throw new NotFoundException({ code: 'version_inexistente', detail: 'Esa versión no existe.' });
      return { ...x, nombre: `${doc.nombre} v${x.version}.${EXTENSION_POR_MIME[x.mime] ?? 'bin'}` };
    });
    if (!(await this.storage.existe(v.storageKey))) {
      throw new NotFoundException({ code: 'archivo_ausente', detail: 'El registro existe, pero su archivo no está en el almacén.' });
    }
    return { buffer: await this.storage.leer(v.storageKey), mime: v.mime, nombre: v.nombre };
  }

  async ejecutar(documentoId: string, version?: number) {
    return this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({
        where: { id: documentoId, deletedAt: null },
        include: { versiones: { orderBy: { version: 'desc' } }, tipo: true },
      });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });
      exigirSensible(doc.tipo.clave);

      const v = version ? doc.versiones.find((x) => x.version === version) : doc.versiones[0];
      if (!v) throw new NotFoundException({ code: 'version_inexistente', detail: 'Esa versión no existe.' });

      /*
       * Antes se firmaba la URL sin más. S3 firma cualquier clave, exista o
       * no, así que un registro sin archivo —los de la semilla, o una carga
       * que se cortó a medias— abría una pestaña en blanco con un XML de
       * error de S3 dentro. Un HEAD antes de firmar cuesta milisegundos y
       * convierte eso en un mensaje que se entiende.
       */
      if (!(await this.storage.existe(v.storageKey))) {
        throw new NotFoundException({
          code: 'archivo_ausente',
          detail: esDeSemilla(v.hashSha256)
            ? 'Este documento viene de los datos de ejemplo y no tiene archivo real. Carga una versión para poder descargarlo.'
            : 'El registro existe, pero su archivo no está en el almacén. Vuelve a cargar la versión.',
        });
      }

      const extension = EXTENSION_POR_MIME[v.mime] ?? 'bin';
      const url = await this.storage.urlDeDescarga(v.storageKey, `${doc.nombre} v${v.version}.${extension}`);
      return { url, version: v.version, expiraEnSegundos: 300 };
    });
  }
}

/**
 * La semilla marca sus versiones con `seed-<uuid>` en el campo de hash. Es la
 * única forma de distinguir "nunca tuvo archivo" de "se perdió el archivo",
 * y esa diferencia cambia por completo lo que hay que decirle al usuario.
 */
export const esDeSemilla = (hash: string | null) => !!hash?.startsWith('seed-');
