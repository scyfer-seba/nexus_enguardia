import type { EstadoRequisito } from './preparacion';
import type { ListarAuditoriasDTO } from '../../../../packages/domain/auditorias.schema';

export const AUDITORIA_REPO = Symbol('AuditoriaRepositorio');

export interface FilaAuditoria {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
  fecha: Date;
  lugar: string | null;
  alcance: string | null;
  cerrada: boolean;
  responsable: string | null;
  nivelPreparacion: number;
  requisitos: number;
  noConformes: number;
}

export interface RequisitoDetalle {
  id: string;
  nombre: string;
  criticidad: number;
  estadoManual: string | null;
  documentosEsperados: number;
  estado: EstadoRequisito;
  documentos: { id: string; codigo: string; titulo: string; estadoSgi: string; aprobado: boolean }[];
}

export interface AuditoriaDetalle extends FilaAuditoria {
  planCierre: RequisitoDetalle[];
  requisitosDetalle: RequisitoDetalle[];
}

/** Fila cruda: la auditoría con sus requisitos y los documentos SGI de cada uno. */
export interface AuditoriaConRequisitos {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
  fecha: Date;
  lugar: string | null;
  alcance: string | null;
  cerrada: boolean;
  responsable: string | null;
  requisitos: {
    id: string;
    nombre: string;
    criticidad: number;
    estadoManual: 'COMPLETADO' | 'EN_PROCESO' | 'NO_APLICA' | null;
    documentosEsperados: number;
    documentos: {
      id: string;
      codigo: string;
      titulo: string;
      estadoSgi: string;
      aprobadoPorId: string | null;
      fechaRevision: Date | null;
    }[];
  }[];
}

export interface AuditoriaRepositorio {
  crear(datos: {
    id: string;
    codigo: string;
    nombre: string;
    tipo: string;
    fecha: Date;
    responsableId: string;
    lugar?: string;
    alcance?: string;
  }): Promise<void>;
  porCodigo(codigo: string): Promise<{ id: string } | null>;
  listar(filtro: ListarAuditoriasDTO): Promise<AuditoriaConRequisitos[]>;
  detalle(id: string): Promise<AuditoriaConRequisitos | null>;
  fijarRequisito(
    auditoriaId: string,
    req: {
      id?: string;
      nombre: string;
      criticidad: number;
      estadoManual: string | null;
      documentosEsperados: number;
      documentosSgi: string[];
    },
  ): Promise<{ id: string }>;
  cerrar(id: string): Promise<void>;
  /** Borra la auditoría con sus requisitos y vínculos a documentos SGI (los documentos no se tocan). */
  eliminar(id: string): Promise<void>;
  /** Marca un requisito como aprobado (estadoManual = COMPLETADO). */
  aprobarRequisito(reqId: string): Promise<void>;
}
