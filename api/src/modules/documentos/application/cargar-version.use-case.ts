import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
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

  async ejecutar(documentoId: string, clave: string, opciones: { nuevoVencimiento?: Date; nuevaEmision?: Date; indefinido?: boolean; nota?: string; armadoEnServidor?: boolean }) {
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
    // El tope es para lo que sube el navegador; contrato + anexo unidos aquí pueden pasarlo (escaneos de 25 páginas).
    if (meta.tamanoBytes > TAMANO_MAXIMO_BYTES && !opciones.armadoEnServidor) {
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

      if (opciones.indefinido) {
        // Plazo indefinido: el documento deja de vencer y sus avisos pendientes ya no tienen sentido.
        await tx.documento.update({ where: { id: documentoId }, data: { fechaVencimiento: null } });
        await tx.alerta.updateMany({ where: { documentoId, estado: 'PENDIENTE' }, data: { estado: 'DESCARTADA' } });
        opciones.nuevoVencimiento = undefined;
      }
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

  /**
   * Extensión de plazo de un contrato: el anexo (PDF o foto) se agrega AL FINAL del archivo vigente y el
   * resultado queda como versión nueva, con el vencimiento nuevo o indefinido. Las versiones anteriores no se tocan.
   */
  async extender(documentoId: string, anexo: { base64: string; mime: string }, plazo: { nuevoVencimiento?: Date; indefinido?: boolean }) {
    const { tenantId } = contextoActual();
    const doc = await this.prisma.enTenant((tx) => tx.documento.findFirst({
      where: { id: documentoId, deletedAt: null },
      include: { tipo: true, versiones: { orderBy: { version: 'desc' }, take: 1 } },
    }));
    if (!doc) throw new NotFoundException({ code: 'documento_inexistente', detail: 'El documento no existe.' });
    if (doc.tipo.clave !== 'contrato') throw new BadRequestException({ code: 'no_es_contrato', detail: 'Solo los contratos se extienden con anexo.' });
    if (!plazo.indefinido && !plazo.nuevoVencimiento) throw new BadRequestException({ code: 'sin_plazo', detail: 'Indica el nuevo vencimiento o plazo indefinido.' });

    const pdf = await PDFDocument.create();
    const agregar = async (buf: Buffer, mime: string) => {
      if (mime === 'application/pdf') {
        const o = await PDFDocument.load(buf, { ignoreEncryption: true });
        (await pdf.copyPages(o, o.getPageIndices())).forEach((p) => pdf.addPage(p));
      } else if (mime === 'image/jpeg' || mime === 'image/png') {
        const img = mime === 'image/png' ? await pdf.embedPng(buf) : await pdf.embedJpg(buf);
        const f = Math.min(595 / img.width, 842 / img.height, 1);
        pdf.addPage([img.width * f, img.height * f]).drawImage(img, { x: 0, y: 0, width: img.width * f, height: img.height * f });
      } else {
        throw new BadRequestException({ code: 'formato_no_admitido', detail: 'Para unir, el contrato y el anexo deben ser PDF, JPG o PNG.' });
      }
    };
    const actual = doc.versiones[0];
    if (actual) await agregar(await this.storage.leer(actual.storageKey), actual.mime);
    await agregar(Buffer.from(anexo.base64, 'base64'), anexo.mime);

    const clave = `${tenantId}/${doc.trabajadorId}/${doc.id}/v${doc.versionActual + 1}-${randomUUID().slice(0, 8)}`;
    await this.storage.guardar(clave, Buffer.from(await pdf.save()), 'application/pdf');
    const fin = plazo.indefinido ? 'indefinido' : `hasta ${plazo.nuevoVencimiento!.toISOString().slice(0, 10)}`;
    return this.ejecutar(documentoId, clave, { ...plazo, armadoEnServidor: true, nota: `Extensión de plazo (${fin}): anexo agregado al final` });
  }
}
