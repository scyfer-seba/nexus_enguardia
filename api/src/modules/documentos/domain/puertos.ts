import type { Documento } from './documento';
import type { EstadoDocumento, ListarDocumentosDTO } from '../../../../packages/domain/documentos.schema';

/**
 * Puertos: lo que el dominio necesita del mundo exterior, expresado como
 * interfaces. Las implementaciones viven en infrastructure/ y se inyectan por
 * token. Cambiar de S3 a Azure Blob, o de correo a WhatsApp, no toca esta capa.
 */

export const DOCUMENTO_REPO = Symbol('DocumentoRepositorio');
export const STORAGE = Symbol('AlmacenArchivos');
export const BUS = Symbol('BusEventos');

export interface FilaDocumento {
  id: string;
  nombre: string;
  estado: EstadoDocumento;
  diasRestantes: number | null;
  fechaEmision: Date | null;
  fechaVencimiento: Date | null;
  /** Tipos de revisión (prevención): fecha sugerida de revisión; no vence. */
  fechaRevision: Date | null;
  versionActual: number;
  favorito: boolean;
  /** AAAA-MM en los tipos mensuales; null en el resto. */
  periodo: string | null;
  responsable: string | null;
  trabajador: { id: string; nombres: string; apellidos: string; rut: string; instalacion: string | null };
  tipo: { id: string; clave: string; nombre: string; categoria: string; critico: boolean; esRevision: boolean };
}

export interface DocumentoRepositorio {
  guardar(doc: Documento): Promise<void>;
  porId(id: string): Promise<Documento | null>;
  /** Lee de la vista v_documento_estado: el estado llega ya calculado. */
  listar(filtro: ListarDocumentosDTO): Promise<{ filas: FilaDocumento[]; siguienteCursor?: string }>;
  agregarVersion(v: {
    documentoId: string;
    version: number;
    storageKey: string;
    mime: string;
    tamanoBytes: number;
    hashSha256: string;
    nota?: string;
  }): Promise<void>;
  hashYaExiste(documentoId: string, hash: string): Promise<boolean>;
}

export interface AlmacenArchivos {
  /**
   * URL de subida directa: el archivo nunca atraviesa la API.
   * `tamanoBytes` entra en la firma, de modo que S3 rechaza un cuerpo de
   * otro tamaño. Es la única barrera que un cliente no puede saltarse.
   */
  urlDeSubida(clave: string, mime: string, tamanoBytes?: number): Promise<{ url: string; expiraEn: number }>;
  /** URL de descarga firmada y de vida corta. El bucket no es público. */
  urlDeDescarga(clave: string, nombreArchivo: string): Promise<string>;
  metadatos(clave: string): Promise<{ tamanoBytes: number; mime: string; hashSha256: string }>;
  /** ¿El objeto está realmente en el bucket? Firmar una URL no lo comprueba. */
  existe(clave: string): Promise<boolean>;
  /** Descarga el contenido a memoria. Solo para armar el ZIP por lotes. */
  leer(clave: string): Promise<Buffer>;
  /** Sube desde el servidor (p. ej. contrato + anexo unidos). */
  guardar(clave: string, cuerpo: Buffer, mime: string): Promise<void>;
}

export interface EventoDominio {
  nombre: string;
  payload: Record<string, unknown>;
}

export interface BusEventos {
  publicar(evento: EventoDominio): Promise<void>;
}
