/**
 * Contrato compartido del módulo Sistema de Gestión (SGI).
 *
 * Mismo criterio que documentos.schema.ts: un solo esquema Zod valida el
 * formulario del navegador y el body del servidor, y las constantes de estado
 * y tipo se declaran una sola vez para que dominio, API y frontend no se
 * separen.
 */
import { z } from 'zod';

export const ESTADOS_SGI = ['EN_PROCESO', 'PARA_FIRMA', 'APROBADO'] as const;
export type EstadoSgi = (typeof ESTADOS_SGI)[number];

/**
 * Pauta de codificación (procedimiento de control documental):
 * `Tipo-Área-Correlativo`, p. ej. PR-GOS-001. El correlativo es una sola
 * sucesión para todo el SGI (001, 002, 003…), no se reinicia por tipo ni área.
 */
export const PREFIJO_TIPO = {
  manual: 'MA',
  procedimiento: 'PR',
  instructivo: 'IN',
  politica: 'PO',
  matriz: 'MT',
  plan: 'PL',
  programa: 'PG',
  registro: 'RG',
  formulario: 'FO',
  mapa: 'FL',
  externo: 'DE',
  lista: 'LIS',
} as const;
/** Etiquetas para mostrar (la clave es lo que se guarda). */
export const ETIQUETA_TIPO: Record<keyof typeof PREFIJO_TIPO, string> = {
  manual: 'Manual',
  procedimiento: 'Procedimiento',
  instructivo: 'Instructivo',
  politica: 'Política',
  matriz: 'Matriz / Tabla',
  plan: 'Plan',
  programa: 'Programa',
  registro: 'Registro / Informe / Reporte',
  formulario: 'Formulario / Lista',
  mapa: 'Mapa / Flujo / Esquema',
  externo: 'Documento externo',
  lista: 'Lista',
};
/** Áreas o sistemas responsables (el segundo bloque del código). */
export const AREAS_SGI: [string, string][] = [
  ['COM', 'Comercial'], ['RES', 'Reclutamiento y Selección'], ['RHH', 'Recursos Humanos'],
  ['POV', 'Post Venta'], ['PARA', 'Procesos de Apoyo'], ['GOS', 'Sistema de Gestión de OSP'],
  ['OPE', 'Operacional'], ['ADM', 'Administrativo'], ['REG', 'Regulatorio'],
  ['ING', 'Ingeniería'], ['PRO', 'Proyectos'], ['SER', 'Servicios'],
  ['OSP', 'Operaciones de Seguridad Privada'],
];
export type TipoSgi = keyof typeof PREFIJO_TIPO;
export const TIPOS_SGI = Object.keys(PREFIJO_TIPO) as [TipoSgi, ...TipoSgi[]];

export const crearProcesoSgiSchema = z.object({
  codigo: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .regex(/^[A-Za-z0-9]+$/, 'Solo letras y números, sin espacios')
    .transform((s) => s.toUpperCase()),
  nombre: z.string().trim().min(3).max(120),
});
export type CrearProcesoSgiDTO = z.infer<typeof crearProcesoSgiSchema>;

export const crearDocumentoSgiSchema = z.object({
  procesoId: z.string().uuid(),
  tipo: z.enum(TIPOS_SGI),
  titulo: z.string().trim().min(3).max(180),
  version: z
    .string()
    .trim()
    .regex(/^\d+\.\d+$/, 'Versión con forma mayor.menor, p. ej. 1.0')
    .optional(),
  cicloRevisionMeses: z.coerce.number().int().min(1).max(120).default(12),
  referenciaLegal: z.string().trim().max(180).optional(),
  elaboradoPorId: z.string().uuid().optional(),
  /** Área del código (GOS, OPE…). Si falta, se usa el código del sistema. */
  area: z.enum(AREAS_SGI.map((a) => a[0]) as [string, ...string[]]).optional(),
  /** Número elegido entre los que ofrece `GET /v1/sgi/correlativos`; si falta, el siguiente libre. */
  correlativo: z.coerce.number().int().min(1).max(999).optional(),
  /** Capítulo (1-8) en sistemas por capítulos como ISO 18788. */
  capitulo: z.coerce.number().int().min(1).max(8).optional(),
});
export type CrearDocumentoSgiDTO = z.infer<typeof crearDocumentoSgiSchema>;

/** Campos editables de un documento. `tipo`, `area` y `correlativo` recomponen el código (PR-GOS-001); la versión no cambia. */
export const editarDocumentoSgiSchema = z.object({
  titulo: z.string().trim().min(3).max(180).optional(),
  cicloRevisionMeses: z.coerce.number().int().min(1).max(120).optional(),
  /** AAAA-MM-DD; null la borra. */
  fechaRevision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').nullable().optional(),
  referenciaLegal: z.string().trim().max(180).nullable().optional(),
  capitulo: z.coerce.number().int().min(1).max(8).nullable().optional(),
  tipo: z.enum(TIPOS_SGI).optional(),
  area: z.enum(AREAS_SGI.map((a) => a[0]) as [string, ...string[]]).optional(),
  correlativo: z.coerce.number().int().min(1).max(999).optional(),
});
export type EditarDocumentoSgiDTO = z.infer<typeof editarDocumentoSgiSchema>;

export const listarSgiSchema = z.object({
  procesoId: z.string().uuid().optional(),
  estado: z.enum(ESTADOS_SGI).optional(),
  tipo: z.enum(TIPOS_SGI).optional(),
  q: z.string().trim().max(120).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});
export type ListarSgiDTO = z.infer<typeof listarSgiSchema>;

/**
 * Transiciones "sin firma": no comprometen la validez del documento, así que
 * las cubre SGI_CREAR. Aprobar tiene endpoint y permiso propios (SGI_APROBAR).
 */
export const TRANSICIONES_SUAVES = ['EN_PROCESO', 'PARA_FIRMA'] as const;

export const transicionSuaveSgiSchema = z.object({
  destino: z.enum(TRANSICIONES_SUAVES),
});
export type TransicionSuaveSgiDTO = z.infer<typeof transicionSuaveSgiSchema>;

/** Formatos aceptados para el archivo de un documento SGI. */
export const MIME_SGI = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
] as const;

export const adjuntarArchivoSgiSchema = z.object({
  /** El archivo en base64 (sin el prefijo data:). Las plantillas SGI son pequeñas. */
  base64: z.string().min(1).max(20_000_000),
  nombre: z.string().trim().min(1).max(200),
  mime: z.enum(MIME_SGI),
});
export type AdjuntarArchivoSgiDTO = z.infer<typeof adjuntarArchivoSgiSchema>;
