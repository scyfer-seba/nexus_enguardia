import type { DocumentoSgi } from './documento-sgi';
import type { ListarSgiDTO } from '../../../../packages/domain/sgi.schema';

/**
 * Puertos del módulo SGI. Las implementaciones viven en infrastructure/ y se
 * inyectan por token, igual que en documentos.
 */

export const DOCUMENTO_SGI_REPO = Symbol('DocumentoSgiRepositorio');
export const PROCESO_SGI_REPO = Symbol('ProcesoSgiRepositorio');

export interface FilaDocumentoSgi {
  id: string;
  codigo: string;
  version: string;
  titulo: string;
  tipo: string;
  estado: string;
  fechaAprobacion: Date | null;
  fechaRevision: Date | null;
  referenciaLegal: string | null;
  proceso: { id: string; codigo: string; nombre: string };
  elaboradoPor: string | null;
  revisadoPor: string | null;
  aprobadoPor: string | null;
  nombreArchivo: string | null;
  tieneArchivo: boolean;
}

export interface ProcesoSgiRepositorio {
  listar(): Promise<{ id: string; codigo: string; nombre: string; documentos: number }[]>;
  porId(id: string): Promise<{ id: string; codigo: string; nombre: string } | null>;
  crear(datos: { id: string; codigo: string; nombre: string }): Promise<void>;
  porCodigo(codigo: string): Promise<{ id: string } | null>;
  /** Solo el nombre: el código va dentro de cada código de documento (PR-SEG-001). */
  renombrar(id: string, nombre: string): Promise<boolean>;
  eliminarSiVacio(id: string): Promise<'eliminado' | 'inexistente' | 'con_documentos'>;
}

export interface DocumentoSgiRepositorio {
  crear(doc: DocumentoSgi): Promise<void>;
  guardar(doc: DocumentoSgi): Promise<void>;
  porId(id: string): Promise<DocumentoSgi | null>;
  detalle(id: string): Promise<FilaDocumentoSgi | null>;
  listar(filtro: ListarSgiDTO): Promise<FilaDocumentoSgi[]>;
  /** Siguiente correlativo (1..999) para (proceso, tipo): la parte numérica del código. */
  /** Siguiente número de la sucesión única del SGI (máximo existente + 1). */
  siguienteCorrelativo(): Promise<number>;
  porCodigo(codigo: string): Promise<boolean>;
  /** Fija/reemplaza el archivo adjunto. */
  adjuntarArchivo(id: string, datos: { objectKey: string; nombre: string; mime: string }): Promise<void>;
  archivoDe(id: string): Promise<{ objectKey: string; nombre: string; mime: string } | null>;
  /** Borra el documento; 'en_auditoria' si algún requisito de auditoría lo usa como evidencia. */
  eliminar(id: string): Promise<'ok' | 'en_auditoria'>;
  /** Documentos SGI en estado VIGENTE, para el proceso de auditoría. */
  vigentes(): Promise<{ id: string; codigo: string; version: string; titulo: string }[]>;
}
