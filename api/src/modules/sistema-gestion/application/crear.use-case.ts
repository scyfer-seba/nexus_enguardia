import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DocumentoSgi } from '../domain/documento-sgi';
import { DOCUMENTO_SGI_REPO, PROCESO_SGI_REPO, type DocumentoSgiRepositorio, type ProcesoSgiRepositorio } from '../domain/puertos';
import { contextoActual } from '../../../common/tenant/contexto';
import type { CrearDocumentoSgiDTO } from '../../../../packages/domain/sgi.schema';

/**
 * Alta de un documento SGI. Nace en BORRADOR y con su código ya asignado
 * (`PR-SEG-001`): el correlativo es la sucesión única del SGI (máximo + 1). Con
 * `correlativo` explícito se registra un documento que ya traía su número.
 */
@Injectable()
export class CrearDocumentoSgiUseCase {
  constructor(
    @Inject(DOCUMENTO_SGI_REPO) private readonly repo: DocumentoSgiRepositorio,
    @Inject(PROCESO_SGI_REPO) private readonly procesos: ProcesoSgiRepositorio,
  ) {}

  async ejecutar(dto: CrearDocumentoSgiDTO) {
    const { usuarioId } = contextoActual();

    const proceso = await this.procesos.porId(dto.procesoId);
    if (!proceso) {
      throw new NotFoundException({ code: 'proceso_inexistente', detail: 'Ese proceso del SGI no existe.' });
    }

    const correlativo = dto.correlativo ?? (await this.repo.siguienteCorrelativo(dto.procesoId));

    const doc = DocumentoSgi.crear({
      id: randomUUID(),
      procesoId: dto.procesoId,
      procesoCodigo: dto.area ?? proceso.codigo,
      tipo: dto.tipo,
      correlativo,
      titulo: dto.titulo,
      version: dto.version,
      elaboradoPorId: dto.elaboradoPorId ?? usuarioId,
      cicloRevisionMeses: dto.cicloRevisionMeses,
      referenciaLegal: dto.referenciaLegal ?? null,
    });

    if (dto.correlativo && (await this.repo.porCodigo(doc.codigo, dto.procesoId))) {
      throw new ConflictException({ code: 'codigo_existente', detail: `Ya existe un documento con el código ${doc.codigo} en este sistema.` });
    }
    await this.repo.crear(doc, dto.capitulo);
    return { id: doc.id, codigo: doc.codigo, version: doc.version, estado: doc.estado };
  }
}
