import { Inject, Injectable } from '@nestjs/common';
import { PRONEXO_REPO, type PronexoRepositorio } from '../domain/puertos';
import type { ListarPronexoDTO } from '../../../../packages/domain/documentos.schema';

@Injectable()
export class ListarPronexoUseCase {
  constructor(@Inject(PRONEXO_REPO) private readonly repo: PronexoRepositorio) {}

  ejecutar(filtro: ListarPronexoDTO) {
    return this.repo.listar(filtro);
  }
}
