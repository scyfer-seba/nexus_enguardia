import type {
  ActualizarPronexoDTO,
  CrearPronexoDTO,
  EstadoPronexo,
  ListarPronexoDTO,
} from '../../../../packages/domain/documentos.schema';

/**
 * Puertos del módulo Pronexo. Es una lista de trabajo INDEPENDIENTE del resto
 * de la plataforma (ver PRONEXO.md): vive en su propia tabla (`pronexo_items`),
 * sin FK a `Trabajador` ni a `Documento`. `persona` y `documento` son texto
 * libre que se carga a mano.
 */

export const PRONEXO_REPO = Symbol('PronexoRepositorio');

export interface FilaPronexo {
  id: string;
  persona: string;
  documento: string;
  categoria: string;
  estado: EstadoPronexo;
  fechaLimite: Date | null;
  observacion: string | null;
}

export interface ResumenPronexo {
  totalPendientes: number;
  pendientesRRHH: number;
  pendientesPrevencion: number;
  vencidosSinCargar: number;
}

export interface PronexoRepositorio {
  listar(filtro: ListarPronexoDTO): Promise<FilaPronexo[]>;
  resumen(): Promise<ResumenPronexo>;
  crear(dto: CrearPronexoDTO, creadoPorId: string): Promise<FilaPronexo>;
  actualizarEstado(id: string, dto: ActualizarPronexoDTO): Promise<void>;
  eliminar(id: string): Promise<void>;
}
