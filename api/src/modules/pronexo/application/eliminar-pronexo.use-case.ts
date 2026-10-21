import { Inject, Injectable } from '@nestjs/common';
import { PRONEXO_REPO, type PronexoRepositorio } from '../domain/puertos';

@Injectable()
export class EliminarPronexoUseCase {
  constructor(@Inject(PRONEXO_REPO) private readonly repo: PronexoRepositorio) {}

  ejecutar(id: string) {
    return this.repo.eliminar(id);
  }
}
