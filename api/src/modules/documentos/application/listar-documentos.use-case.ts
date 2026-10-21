import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENTO_REPO, type DocumentoRepositorio } from '../domain/puertos';
import type { ListarDocumentosDTO } from '../../../../packages/domain/documentos.schema';

/** Consulta de lectura: delega en el repositorio, que lee la vista de estado. */
@Injectable()
export class ListarDocumentosUseCase {
  constructor(@Inject(DOCUMENTO_REPO) private readonly repo: DocumentoRepositorio) {}

  ejecutar(filtro: ListarDocumentosDTO) {
    return this.repo.listar(filtro);
  }
}
