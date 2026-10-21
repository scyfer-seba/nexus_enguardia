import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Documento } from '../domain/documento';
import { BUS, DOCUMENTO_REPO, STORAGE, type BusEventos, type DocumentoRepositorio, type AlmacenArchivos } from '../domain/puertos';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { MIME_PERMITIDOS, TAMANO_MAXIMO_BYTES, TAMANO_MAXIMO_LEGIBLE, type CrearDocumentoDTO } from '../../../../packages/domain/documentos.schema';

/**
 * Caso de uso: registrar un documento nuevo y devolver la URL de subida.
 *
 * El flujo es en dos tiempos a propósito:
 *   1. Esta llamada crea el registro y firma una URL de subida.
 *   2. El navegador sube el archivo directo a S3 y confirma con
 *      ConfirmarCargaUseCase.
 * Así la API no se convierte en cuello de botella con archivos de 25 MB y la
 * carga múltiple por arrastrar y soltar no bloquea al usuario.
 */
@Injectable()
export class RegistrarDocumentoUseCase {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOCUMENTO_REPO) private readonly repo: DocumentoRepositorio,
    @Inject(STORAGE) private readonly storage: AlmacenArchivos,
    @Inject(BUS) private readonly bus: BusEventos,
  ) {}

  async ejecutar(dto: CrearDocumentoDTO, mime: string, tamanoBytes?: number) {
    if (!MIME_PERMITIDOS.includes(mime as (typeof MIME_PERMITIDOS)[number])) {
      throw new NotFoundException({ code: 'formato_no_admitido', detail: 'Acepta PDF, JPG, PNG, Word o Excel.' });
    }
    // Se rechaza ANTES de crear el registro: si no, un archivo demasiado
    // grande dejaría un documento huérfano sin versión en la base.
    if (tamanoBytes && tamanoBytes > TAMANO_MAXIMO_BYTES) {
      throw new NotFoundException({
        code: 'archivo_demasiado_grande',
        detail: `El archivo pesa ${(tamanoBytes / 1024 / 1024).toFixed(1)} MB y el máximo es ${TAMANO_MAXIMO_LEGIBLE}.`,
      });
    }
    const { tenantId, usuarioId } = contextoActual();

    return this.prisma.enTenant(async (tx) => {
      const tipo = await tx.tipoDocumento.findFirst({ where: { id: dto.tipoDocumentoId, activo: true } });
      if (!tipo) throw new NotFoundException({ code: 'tipo_inexistente', detail: 'Ese tipo de documento no existe.' });

      const trabajador = await tx.trabajador.findFirst({ where: { id: dto.trabajadorId, deletedAt: null } });
      if (!trabajador) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'El trabajador no existe o fue eliminado.' });

      // La regla de negocio vive en la entidad, no en el servicio.
      const doc = Documento.crear({
        id: randomUUID(),
        trabajadorId: dto.trabajadorId,
        tipoDocumentoId: dto.tipoDocumentoId,
        nombre: dto.nombre,
        fechaEmision: dto.fechaEmision ?? null,
        fechaVencimiento: dto.fechaVencimiento ?? null,
        // "Renovable" (vencimientoOpcional): el tipo tiene avisos configurados
        // pero no obliga a poner fecha al cargar el documento.
        requiereVencimiento: tipo.requiereVencimiento && !tipo.vencimientoOpcional,
        critico: tipo.critico,
      });

      await tx.documento.create({
        data: {
          id: doc.id,
          tenantId,
          trabajadorId: doc.trabajadorId,
          tipoDocumentoId: doc.tipoDocumentoId,
          nombre: doc.nombre,
          fechaEmision: doc.fechaEmision,
          fechaVencimiento: doc.fechaVencimiento,
          responsableId: dto.responsableId ?? usuarioId,
          // Prisma exige su propio tipo de entrada para columnas jsonb: es
          // más estricto que un objeto cualquiera porque prohíbe `undefined`,
          // que PostgreSQL no sabe representar. El esquema Zod ya garantizó
          // que aquí solo llega JSON válido.
          metadatos: dto.metadatos as Prisma.InputJsonObject,
        },
      });

      // Las alertas se programan aquí, no cuando el worker despierta: si el
      // documento se crea con vencimiento a 3 días, el aviso ya existe.
      const dias = dto.diasAlerta ?? tipo.diasAlerta;
      if (doc.fechaVencimiento) {
        await tx.alerta.createMany({
          data: doc.fechasDeAviso(dias).map((fecha, i) => ({
            tenantId,
            documentoId: doc.id,
            diasAntes: dias[i],
            fechaObjetivo: fecha,
          })),
          skipDuplicates: true,
        });
      }

      const clave = `${tenantId}/${doc.trabajadorId}/${doc.id}/v1`;
      const subida = await this.storage.urlDeSubida(clave, mime, tamanoBytes);

      await this.bus.publicar({
        nombre: 'documento.registrado',
        payload: { documentoId: doc.id, trabajadorId: doc.trabajadorId, tipo: tipo.clave },
      });

      return {
        documentoId: doc.id,
        estado: doc.estado(),
        subida: { ...subida, clave, tamanoMaximoBytes: TAMANO_MAXIMO_BYTES },
      };
    });
  }
}
