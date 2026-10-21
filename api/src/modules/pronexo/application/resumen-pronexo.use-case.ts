import { Inject, Injectable } from '@nestjs/common';
import { PRONEXO_REPO, type PronexoRepositorio } from '../domain/puertos';

@Injectable()
export class ResumenPronexoUseCase {
  constructor(@Inject(PRONEXO_REPO) private readonly repo: PronexoRepositorio) {}

  ejecutar() {
    return this.repo.resumen();
  }
}
