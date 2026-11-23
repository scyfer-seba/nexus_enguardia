import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Documento } from '../domain/documento';
import { BUS, DOCUMENTO_REPO, STORAGE, type BusEventos, type DocumentoRepositorio, type AlmacenArchivos } from '../domain/puertos';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { MIME_PERMITIDOS, TAMANO_MAXIMO_BYTES, TAMANO_MAXIMO_LEGIBLE, type CrearDocumentoDTO } from '../../../../packages/domain/documentos.schema';

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
/** '2026-10' → 'OCT. 2026' (el mismo formato que usa la carga por carpetas). */
const nombrePeriodo = (p: string) => `${MESES[Number(p.slice(5)) - 1]}. ${p.slice(0, 4)}`;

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
/** Fecha + n meses (vigencia fija del tipo). */
const sumarMeses = (d: Date | string, n: number) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };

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

      // Tipos que se piden cada mes: el período es obligatorio, cada uno es su propio
      // documento (no una versión) y el nombre lo fija el servidor.
      let nombre = dto.nombre;
      if (tipo.periodico) {
        const periodo = (dto.metadatos as Record<string, unknown>)?.periodo;
        if (typeof periodo !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) {
          throw new BadRequestException({ code: 'periodo_requerido', detail: 'Indica el período (mes y año) del documento.' });
        }
        const ya = await tx.documento.findFirst({
          where: { trabajadorId: dto.trabajadorId, tipoDocumentoId: tipo.id, deletedAt: null, metadatos: { path: ['periodo'], equals: periodo } },
          select: { id: true },
        });
        if (ya) {
          throw new ConflictException({ code: 'periodo_existente', detail: 'Ya hay un documento de ese período. Para corregirlo, cárgalo como versión nueva.' });
        }
        nombre = `${tipo.nombre} · ${nombrePeriodo(periodo)}`;
      }

      // Tipos de revisión (prevención): la fecha es «considerar revisión», no vencimiento.
      const fechaSugerida = dto.fechaVencimiento ?? (tipo.vigenciaMeses && dto.fechaEmision ? sumarMeses(dto.fechaEmision, tipo.vigenciaMeses) : null);
      const fechaRevision = tipo.esRevision ? fechaSugerida : null;

      // La regla de negocio vive en la entidad, no en el servicio.
      const doc = Documento.crear({
        id: randomUUID(),
        trabajadorId: dto.trabajadorId,
        tipoDocumentoId: dto.tipoDocumentoId,
        nombre,
        fechaEmision: dto.fechaEmision ?? null,
        fechaVencimiento: tipo.esRevision ? null : fechaSugerida,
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
          fechaRevision,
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
