import { Inject, Injectable } from '@nestjs/common';
import { PRONEXO_REPO, type PronexoRepositorio } from '../domain/puertos';
import type { ActualizarPronexoDTO } from '../../../../packages/domain/documentos.schema';

@Injectable()
export class ActualizarPronexoUseCase {
  constructor(@Inject(PRONEXO_REPO) private readonly repo: PronexoRepositorio) {}

  ejecutar(documentoId: string, dto: ActualizarPronexoDTO) {
    return this.repo.actualizarEstado(documentoId, dto);
  }
}
