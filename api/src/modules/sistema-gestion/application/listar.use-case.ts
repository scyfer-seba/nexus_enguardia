import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENTO_SGI_REPO, type DocumentoSgiRepositorio, type FilaDocumentoSgi } from '../domain/puertos';
import { TRANSICIONES } from '../domain/documento-sgi';
import type { ListarSgiDTO } from '../../../../packages/domain/sgi.schema';

/**
 * Listado maestro del SGI. Devuelve, junto a cada fila, las transiciones
 * legales desde su estado actual: así la pantalla habilita botones sin
 * replicar la máquina de estados y sin adivinar.
 */
@Injectable()
export class ListarSgiUseCase {
  constructor(@Inject(DOCUMENTO_SGI_REPO) private readonly repo: DocumentoSgiRepositorio) {}

  async ejecutar(filtro: ListarSgiDTO): Promise<{ filas: (FilaDocumentoSgi & { transiciones: string[] })[] }> {
    const filas = await this.repo.listar(filtro);
    return {
      filas: filas.map((f) => ({
        ...f,
        transiciones: TRANSICIONES[f.estado as keyof typeof TRANSICIONES] ?? [],
      })),
    };
  }
}
