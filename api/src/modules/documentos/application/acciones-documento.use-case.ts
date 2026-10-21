import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { BUS, STORAGE, type AlmacenArchivos, type BusEventos } from '../domain/puertos';
import { MIME_PERMITIDOS, TAMANO_MAXIMO_BYTES, TAMANO_MAXIMO_LEGIBLE } from '../../../../packages/domain/documentos.schema';

/**
 * Todo lo que se hace sobre un documento que YA existe: verlo en detalle,
 * leer su versionado real, marcarlo, comentarlo, pedir una URL para subir la
 * versión siguiente y darlo de baja.
 *
 * Estas operaciones no tienen invariantes de dominio propias —el versionado y
 * el estado los gobiernan `CargarVersionUseCase` y la vista— así que viven
 * juntas en un caso de uso de aplicación en vez de inflar la entidad.
 */
@Injectable()
export class AccionesDocumentoUseCase {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: AlmacenArchivos,
    @Inject(BUS) private readonly bus: BusEventos,
  ) {}

  /**
   * Detalle completo para el panel lateral.
   *
   * Devuelve `mime` y `tamanoBytes` de la versión vigente, que es lo que la
   * pantalla mostraba inventado ("PDF · —"), y el versionado real.
   */
  async detalle(id: string) {
    return this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({
        where: { id, deletedAt: null },
        include: {
          tipo: true,
          responsable: { select: { id: true, nombre: true, email: true } },
          trabajador: { select: { id: true, nombres: true, apellidos: true, rut: true } },
          versiones: {
            orderBy: { version: 'desc' },
            include: { subidoPor: { select: { nombre: true } } },
          },
          comentarios: { orderBy: { createdAt: 'desc' } },
        },
      });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });

      // Los comentarios no tienen relación declarada con Usuario (autorId es
      // un uuid suelto), así que los autores se resuelven en una consulta.
      const autores = await tx.usuario.findMany({
        where: { id: { in: [...new Set(doc.comentarios.map((c) => c.autorId))] } },
        select: { id: true, nombre: true },
      });
      const nombreDe = new Map(autores.map((a) => [a.id, a.nombre]));

      const vigente = doc.versiones[0] ?? null;

      return {
        id: doc.id,
        nombre: doc.nombre,
        fechaEmision: doc.fechaEmision,
        fechaVencimiento: doc.fechaVencimiento,
        favorito: doc.favorito,
        versionActual: doc.versionActual,
        metadatos: doc.metadatos,
        tipo: {
          id: doc.tipo.id, clave: doc.tipo.clave, nombre: doc.tipo.nombre,
          categoria: doc.tipo.categoria, critico: doc.tipo.critico,
          requiereVencimiento: doc.tipo.requiereVencimiento, diasAlerta: doc.tipo.diasAlerta,
        },
        trabajador: doc.trabajador,
        responsable: doc.responsable,
        archivo: vigente
          ? { mime: vigente.mime, tamanoBytes: vigente.tamanoBytes, subidoAt: vigente.subidoAt }
          : null,
        versiones: doc.versiones.map((v) => ({
          version: v.version,
          nota: v.nota,
          mime: v.mime,
          tamanoBytes: v.tamanoBytes,
          subidoAt: v.subidoAt,
          subidoPor: v.subidoPor?.nombre ?? 'Sistema',
        })),
        comentarios: doc.comentarios.map((c) => ({
          id: c.id,
          texto: c.texto,
          createdAt: c.createdAt,
          autor: nombreDe.get(c.autorId) ?? 'Usuario retirado',
        })),
      };
    });
  }

  /**
   * Paso 1 de una versión nueva sobre un documento existente.
   *
   * Sin esto, la interfaz no podía cargar versiones: `POST /:id/versiones`
   * confirma una subida, pero nadie firmaba la URL ni fijaba una clave que no
   * pisara la anterior. La clave lleva el número de versión justamente para
   * eso: los archivos no se sobrescriben nunca.
   */
  async urlParaVersionNueva(id: string, mime: string, tamanoBytes?: number) {
    if (!MIME_PERMITIDOS.includes(mime as (typeof MIME_PERMITIDOS)[number])) {
      throw new ForbiddenException({ code: 'formato_no_admitido', detail: 'Acepta PDF, JPG, PNG, Word o Excel.' });
    }
    if (tamanoBytes && tamanoBytes > TAMANO_MAXIMO_BYTES) {
      throw new ForbiddenException({
        code: 'archivo_demasiado_grande',
        detail: `El archivo pesa ${(tamanoBytes / 1024 / 1024).toFixed(1)} MB y el máximo es ${TAMANO_MAXIMO_LEGIBLE}.`,
      });
    }
    const { tenantId } = contextoActual();

    return this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({ where: { id, deletedAt: null } });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });

      // Sufijo aleatorio: si una subida se abandona a medias, el reintento no
      // choca contra el objeto incompleto que quedó en el bucket.
      const clave = `${tenantId}/${doc.trabajadorId}/${doc.id}/v${doc.versionActual + 1}-${randomUUID().slice(0, 8)}`;
      const subida = await this.storage.urlDeSubida(clave, mime, tamanoBytes);
      return { ...subida, clave, version: doc.versionActual + 1, tamanoMaximoBytes: TAMANO_MAXIMO_BYTES };
    });
  }

  async marcarFavorito(id: string, favorito: boolean) {
    return this.prisma.enTenant(async (tx) => {
      const n = await tx.documento.updateMany({ where: { id, deletedAt: null }, data: { favorito } });
      if (n.count === 0) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });
      return { id, favorito };
    });
  }

  /**
   * Baja lógica. Nunca DELETE: la documentación laboral debe poder exhibirse
   * años después del finiquito. Las alertas pendientes sí se descartan, porque
   * seguir avisando de un documento retirado es ruido.
   */
  async eliminar(id: string) {
    return this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({ where: { id, deletedAt: null } });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });

      await tx.documento.update({ where: { id }, data: { deletedAt: new Date() } });
      await tx.alerta.updateMany({ where: { documentoId: id, estado: 'PENDIENTE' }, data: { estado: 'DESCARTADA' } });

      await this.bus.publicar({ nombre: 'documento.eliminado', payload: { documentoId: id } });
      return { id, eliminado: true };
    });
  }

  async comentar(id: string, texto: string) {
    const { usuarioId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });

      const c = await tx.comentarioDocumento.create({
        data: { documentoId: id, autorId: usuarioId, texto: texto.trim().slice(0, 2000) },
      });
      const autor = await tx.usuario.findUnique({ where: { id: usuarioId }, select: { nombre: true } });
      return { id: c.id, texto: c.texto, createdAt: c.createdAt, autor: autor?.nombre ?? 'Usuario' };
    });
  }
}
