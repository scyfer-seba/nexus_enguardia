/**
 * Contrato compartido entre API, worker y frontend.
 * Un solo esquema Zod valida el formulario en el navegador y el body en el
 * servidor: cuando cambia una regla, es imposible que una de las dos capas
 * se quede atrás.
 */
import { z } from 'zod';

export const EstadoDocumento = {
  PERMANENTE: 'PERMANENTE',
  VIGENTE: 'VIGENTE',
  POR_VENCER: 'POR_VENCER',
  CRITICO: 'CRITICO',
  VENCE_HOY: 'VENCE_HOY',
  VENCIDO: 'VENCIDO',
} as const;
export type EstadoDocumento = (typeof EstadoDocumento)[keyof typeof EstadoDocumento];

/** Días de anticipación ofrecidos en la interfaz, más cualquier valor propio. */
export const DIAS_ALERTA_SUGERIDOS = [60, 30, 15, 7, 1] as const;

export const diasAlertaSchema = z
  .array(z.number().int().min(1).max(365))
  .max(8, 'Más de ocho avisos por documento saturan la bandeja del responsable')
  .transform((d) => [...new Set(d)].sort((a, b) => b - a));

/**
 * JSON estricto para los campos `metadatos` y la bitácora.
 *
 * `z.record(z.unknown())` parece equivalente pero no lo es: `unknown` admite
 * `undefined` y funciones, y Prisma rechaza ese tipo al escribir una columna
 * jsonb. Este esquema describe exactamente lo que PostgreSQL puede almacenar.
 */
type JsonPrimitivo = string | number | boolean | null;
export type Json = JsonPrimitivo | Json[] | { [clave: string]: Json };

export const jsonSchema: z.ZodType<Json> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonSchema), z.record(jsonSchema)]),
);

export const crearDocumentoSchema = z
  .object({
    trabajadorId: z.string().uuid(),
    tipoDocumentoId: z.string().uuid(),
    nombre: z.string().trim().min(3).max(180),
    fechaEmision: z.coerce.date().optional(),
    fechaVencimiento: z.coerce.date().optional(),
    responsableId: z.string().uuid().optional(),
    diasAlerta: diasAlertaSchema.optional(),
    metadatos: z.record(jsonSchema).default({}),
  })
  .refine(
    (d) => !d.fechaEmision || !d.fechaVencimiento || d.fechaVencimiento > d.fechaEmision,
    { path: ['fechaVencimiento'], message: 'El vencimiento debe ser posterior a la emisión' },
  );
export type CrearDocumentoDTO = z.infer<typeof crearDocumentoSchema>;

export const listarDocumentosSchema = z.object({
  q: z.string().trim().max(120).optional(),
  estado: z.nativeEnum(EstadoDocumento).optional(),
  trabajadorId: z.string().uuid().optional(),
  instalacionId: z.string().uuid().optional(),
  tipoDocumentoId: z.string().uuid().optional(),
  soloFavoritos: z.coerce.boolean().default(false),
  orden: z.enum(['vencimiento', 'emision', 'trabajador']).default('vencimiento'),
  /** Paginación por cursor: estable aunque se inserten filas mientras se pagina. */
  cursor: z.string().optional(),
  // Tope alto porque la interfaz aún carga el archivo completo en memoria.
  // Cuando el volumen lo pida, la pantalla debe paginar con `cursor` y este
  // número vuelve a 100.
  limite: z.coerce.number().int().min(1).max(20000).default(50), // ponytail: sin paginar; con >20.000 documentos hay que paginar con cursor (ojo: no soporta fechaVencimiento NULL)
});
export type ListarDocumentosDTO = z.infer<typeof listarDocumentosSchema>;

/** Tipos de archivo aceptados. Se verifica el contenido real, no la extensión. */
export const MIME_PERMITIDOS = [
  'application/pdf', 'image/jpeg', 'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
] as const;
export const EXTENSION_POR_MIME: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};
/**
 * Tope por archivo.
 *
 * 4 MB da de sobra para un PDF escaneado de varias páginas o una foto de
 * credencial. Lo que deja fuera son los escaneos a 600 dpi sin comprimir, que
 * es justo lo que conviene rechazar: multiplican el costo de almacenamiento y
 * el tiempo de descarga sin aportar legibilidad.
 *
 * Se valida en tres sitios, y los tres hacen falta:
 *   1. el navegador, antes de subir, para avisar al instante;
 *   2. la política firmada de S3, que es la única barrera real —el navegador
 *      se puede saltar, la firma no;
 *   3. al confirmar la versión, comparando el tamaño real que informa S3.
 */
export const TAMANO_MAXIMO_BYTES = 4 * 1024 * 1024;
export const TAMANO_MAXIMO_LEGIBLE = '4 MB';

export const PERMISOS = {
  PERSONAL_VER: 'personal.ver',
  PERSONAL_CREAR: 'personal.crear',
  PERSONAL_ELIMINAR: 'personal.eliminar',
  PERSONAL_BANCARIO: 'personal.bancario',
  DOC_VER: 'doc.ver',
  DOC_SUBIR: 'doc.subir',
  DOC_DESCARGAR: 'doc.descargar',
  DOC_ELIMINAR: 'doc.eliminar',
  ADM_USUARIOS: 'adm.usuarios',
  ADM_ROLES: 'adm.roles',
  ADM_CONFIG: 'adm.config',
  ADM_BITACORA: 'adm.bitacora',

  // ─── Guardia Core: sistema de gestión (SGI) ──────────────────────────────
  SGI_VER: 'sgi.ver',
  SGI_CREAR: 'sgi.crear',
  SGI_APROBAR: 'sgi.aprobar',
  SGI_PUBLICAR: 'sgi.publicar',
  SGI_OBSOLETIZAR: 'sgi.obsoletizar',

  // ─── Guardia Core: auditorías ────────────────────────────────────────────
  AUDIT_VER: 'audit.ver',
  AUDIT_CREAR: 'audit.crear',
  AUDIT_REQUISITOS: 'audit.requisitos',
  AUDIT_CERRAR: 'audit.cerrar',

  // ─── Guardia Core: generador documental ─────────────────────────────────
  GEN_VER: 'gen.ver',
  GEN_GENERAR: 'gen.generar',
  // Sensible: en un proyecto con MFA reciente iría detrás de esa comprobación,
  // igual que DOC_DESCARGAR. El proyecto base no la tiene, así que hoy es un
  // permiso plano. Ver nota en generador/interface/generador.controller.ts.
  GEN_EMITIR: 'gen.emitir',

  // ─── Guardia Core: reportes ────────────────────────────────────────────
  REPORTE_VER: 'reporte.ver',
  REPORTE_EXPORTAR: 'reporte.exportar',

  // ─── Liquidaciones de sueldo (independiente de documentos) ──────────────
  LIQ_VER: 'liq.ver',
  LIQ_CREAR: 'liq.crear',
  LIQ_ELIMINAR: 'liq.eliminar',

  // ─── Pronexo: control de carga documental a la plataforma del cliente ───
  PRONEXO_VER: 'pronexo.ver',
  PRONEXO_EDITAR: 'pronexo.editar',
  PRONEXO_EXPORTAR: 'pronexo.exportar',
} as const;
export type Permiso = (typeof PERMISOS)[keyof typeof PERMISOS];

// ─── Pronexo ────────────────────────────────────────────────────────────

/**
 * Pronexo es una lista de trabajo INDEPENDIENTE del resto de la plataforma
 * (ver PRONEXO.md): no referencia `Trabajador` ni `Documento`, vive en su
 * propia tabla (`pronexo_items`) y se carga a mano, persona por persona y
 * documento por documento, según lo que pida el cliente Pronexo.
 */
export const EstadoPronexo = {
  PENDIENTE: 'PENDIENTE',
  EN_REVISION: 'EN_REVISION',
  CARGADO: 'CARGADO',
} as const;
export type EstadoPronexo = (typeof EstadoPronexo)[keyof typeof EstadoPronexo];

export const crearPronexoSchema = z.object({
  persona: z.string().trim().min(1).max(200),
  documento: z.string().trim().min(1).max(200),
  categoria: z.string().trim().min(1).max(60),
  fechaLimite: z.coerce.date().optional().nullable(),
  observacion: z.string().trim().max(500).optional().nullable(),
});
export type CrearPronexoDTO = z.infer<typeof crearPronexoSchema>;

export const actualizarPronexoSchema = z.object({
  estado: z.nativeEnum(EstadoPronexo),
  fechaLimite: z.coerce.date().optional().nullable(),
  observacion: z.string().trim().max(500).optional().nullable(),
});
export type ActualizarPronexoDTO = z.infer<typeof actualizarPronexoSchema>;

export const listarPronexoSchema = z.object({
  categoria: z.string().trim().max(60).optional(),
  estado: z.nativeEnum(EstadoPronexo).optional(),
  soloPendientes: z.coerce.boolean().default(false),
  q: z.string().trim().max(120).optional(),
});
export type ListarPronexoDTO = z.infer<typeof listarPronexoSchema>;
