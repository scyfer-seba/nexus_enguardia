import type { DocumentoSgi } from './documento-sgi';
import type { EditarDocumentoSgiDTO, ListarSgiDTO } from '../../../../packages/domain/sgi.schema';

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
  capitulo: number | null;
  cicloRevisionMeses: number;
  oficioNumero: number | null;
  oficioAnio: number | null;
  firmadoEn: Date | null;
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
  crear(doc: DocumentoSgi, capitulo?: number): Promise<void>;
  guardar(doc: DocumentoSgi): Promise<void>;
  /** Siguiente número de oficio del año (correlativo de todo el SGI: GOS-001/2026, GOS-002/2026…). */
  siguienteOficio(anio: number): Promise<number>;
  /** Guarda la aprobación por firma: estado y fechas del documento más los datos del oficio. */
  registrarFirma(doc: DocumentoSgi, oficio: { numero: number; anio: number; firmadoPorId: string }): Promise<void>;
  /** Deshace la firma: vuelve a PARA_FIRMA y borra aprobación, fechas y datos del oficio. */
  revertirFirma(id: string): Promise<void>;
  /** Edición de datos del documento (no toca estado ni código). false si no existe. */
  /** 'duplicado' si el nuevo código ya existe en el sistema; 'firmado' si tiene oficio (el código va dentro del oficio). */
  editar(id: string, datos: EditarDocumentoSgiDTO): Promise<'ok' | 'inexistente' | 'duplicado' | 'firmado'>;
  porId(id: string): Promise<DocumentoSgi | null>;
  detalle(id: string): Promise<FilaDocumentoSgi | null>;
  listar(filtro: ListarSgiDTO): Promise<FilaDocumentoSgi[]>;
  /** Siguiente correlativo (1..999) para (proceso, tipo): la parte numérica del código. */
  /** Siguiente número dentro de un sistema (máximo existente + 1): cada sistema numera aparte. */
  siguienteCorrelativo(procesoId: string): Promise<number>;
  porCodigo(codigo: string, procesoId: string): Promise<boolean>;
  /** Números ya usados con ese prefijo (`MA-GOS-`) dentro del sistema, para ofrecer los libres cercanos. */
  correlativosUsados(prefijo: string, procesoId: string): Promise<number[]>;
  /** Fija/reemplaza el archivo adjunto. */
  adjuntarArchivo(id: string, datos: { objectKey: string; nombre: string; mime: string }): Promise<void>;
  archivoDe(id: string): Promise<{ objectKey: string; nombre: string; mime: string } | null>;
  /** Borra el documento; 'en_auditoria' si algún requisito de auditoría lo usa como evidencia. */
  eliminar(id: string): Promise<'ok' | 'en_auditoria'>;
  /** Documentos SGI en estado VIGENTE, para el proceso de auditoría. */
  vigentes(): Promise<{ id: string; codigo: string; version: string; titulo: string }[]>;
}
