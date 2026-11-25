import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { BUS, STORAGE, type BusEventos, type AlmacenArchivos } from '../domain/puertos';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { TAMANO_MAXIMO_BYTES, TAMANO_MAXIMO_LEGIBLE } from '../../../../packages/domain/documentos.schema';

/**
 * Caso de uso: confirmar una carga y crear una versión.
 *
 * Nunca reemplaza el archivo anterior. Un contrato de 2023 debe seguir siendo
 * recuperable en una fiscalización de 2027, aunque hoy exista un anexo que lo
 * modifique. Renovar = versión nueva + vencimiento corrido.
 */
@Injectable()
export class CargarVersionUseCase {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: AlmacenArchivos,
    @Inject(BUS) private readonly bus: BusEventos,
  ) {}

  async ejecutar(documentoId: string, clave: string, opciones: { nuevoVencimiento?: Date; nuevaEmision?: Date; nota?: string }) {
    const { tenantId, usuarioId } = contextoActual();

    // Se leen los metadatos reales del objeto en S3: el cliente podría mentir
    // sobre tamaño o tipo, el bucket no.
    const meta = await this.storage.metadatos(clave);
    if (meta.tamanoBytes === 0) {
      throw new ConflictException({ code: 'archivo_vacio', detail: 'La subida no se completó. Vuelve a intentarlo.' });
    }
    /*
     * Verificación de tamaño contra el objeto ya subido.
     *
     * La política firmada de S3 ya rechaza lo que se pase del tope, pero MinIO
     * en desarrollo no siempre la aplica igual. Comprobarlo aquí cierra el
     * hueco, y de paso deja el registro sin versión en vez de aceptar un
     * archivo que después no se podrá servir.
     */
    if (meta.tamanoBytes > TAMANO_MAXIMO_BYTES) {
      throw new ConflictException({
        code: 'archivo_demasiado_grande',
        detail: `El archivo pesa ${(meta.tamanoBytes / 1024 / 1024).toFixed(1)} MB y el máximo es ${TAMANO_MAXIMO_LEGIBLE}.`,
      });
    }

    return this.prisma.enTenant(async (tx) => {
      const doc = await tx.documento.findFirst({
        where: { id: documentoId, deletedAt: null },
        include: { tipo: true },
      });
      if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });

      // Idempotencia: si el mismo archivo ya está cargado, no se duplica.
      const repetido = await tx.documentoVersion.findFirst({
        where: { documentoId, hashSha256: meta.hashSha256 },
      });
      if (repetido) {
        return { documentoId, version: repetido.version, duplicado: true };
      }

      // La primera versión debe ser v1: `documento.versionActual` nace en 1 por
      // el default de la columna, así que sumarle 1 daba v2 al primer archivo.
      // Se cuenta desde las versiones reales.
      const ultima = await tx.documentoVersion.findFirst({
        where: { documentoId },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = (ultima?.version ?? 0) + 1;
      await tx.documentoVersion.create({
        data: {
          documentoId,
          version,
          storageKey: clave,
          mime: meta.mime,
          tamanoBytes: meta.tamanoBytes,
          hashSha256: meta.hashSha256,
          nota: opciones.nota,
          subidoPorId: usuarioId,
        },
      });
      // El trigger trg_sincronizar_version actualiza versionActual.

      if (opciones.nuevaEmision) await tx.documento.update({ where: { id: documentoId }, data: { fechaEmision: opciones.nuevaEmision } });
      // Misma fecha que ya tenía: no se reprograman avisos (volverían a salir los ya enviados).
      if (opciones.nuevoVencimiento && +opciones.nuevoVencimiento === +(doc.tipo.esRevision ? doc.fechaRevision ?? 0 : doc.fechaVencimiento ?? 0)) opciones.nuevoVencimiento = undefined;

      if (opciones.nuevoVencimiento && doc.tipo.esRevision) {
        // Prevención: la fecha nueva es de revisión; no vence ni programa correos.
        await tx.documento.update({ where: { id: documentoId }, data: { fechaRevision: opciones.nuevoVencimiento } });
      } else if (opciones.nuevoVencimiento) {
        await tx.documento.update({
          where: { id: documentoId },
          data: { fechaVencimiento: opciones.nuevoVencimiento },
        });
        // Las alertas antiguas dejan de tener sentido: se descartan y se
        // reprograman contra la fecha nueva.
        await tx.alerta.updateMany({
          where: { documentoId, estado: 'PENDIENTE' },
          data: { estado: 'DESCARTADA' },
        });
        await tx.alerta.createMany({
          data: doc.tipo.diasAlerta.map((d) => {
            const f = new Date(opciones.nuevoVencimiento!);
            f.setDate(f.getDate() - d);
            return { tenantId, documentoId, diasAntes: d, fechaObjetivo: f };
          }),
          skipDuplicates: true,
        });
      }

      await this.bus.publicar({
        nombre: 'documento.version.creada',
        payload: { documentoId, version, hash: meta.hashSha256 },
      });

      return { documentoId, version, duplicado: false };
    });
  }
}
