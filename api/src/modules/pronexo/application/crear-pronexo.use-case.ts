import { Inject, Injectable } from '@nestjs/common';
import { PRONEXO_REPO, type PronexoRepositorio } from '../domain/puertos';
import type { CrearPronexoDTO } from '../../../../packages/domain/documentos.schema';

@Injectable()
export class CrearPronexoUseCase {
  constructor(@Inject(PRONEXO_REPO) private readonly repo: PronexoRepositorio) {}

  ejecutar(dto: CrearPronexoDTO, creadoPorId: string) {
    return this.repo.crear(dto, creadoPorId);
  }
}
