/**
 * Contratos de escritura del resto de la plataforma.
 *
 * Mismo criterio que documentos.schema.ts: un solo esquema define qué es un
 * dato válido. El controlador no valida a mano, y el frontend puede aplicar la
 * misma regla sin que las dos capas se separen con el tiempo.
 */
import { z } from 'zod';
import { normalizarRut } from './rut';
import { diasAlertaSchema } from './documentos.schema';

const texto = (min: number, max: number) => z.string().trim().min(min).max(max);
const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

/** Fecha en formato ISO corto. Se acepta '' como "sin dato". */
const fecha = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? new Date(v) : undefined))
  .refine((d) => !d || !Number.isNaN(+d), 'Fecha inválida');

// 'SUSPENDIDO' sigue en el enum de Prisma (no se puede quitar sin migración con
// pérdida) pero ya no se acepta ni se ofrece: el negocio no lo usa.
/** SUSPENDIDO = «Inactivo»: fuera de la dotación, sin requisitos documentales ni cierre de desvinculación. */
export const ESTADOS_TRABAJADOR = ['ACTIVO', 'LICENCIA', 'SUSPENDIDO', 'FINIQUITADO'] as const;

// ─── Personal ───────────────────────────────────────────────────────────────

export const crearTrabajadorSchema = z.object({
  // El RUT se normaliza aquí, no en el controlador: así llega en forma
  // canónica a cualquier consumidor del esquema.
  rut: z.string().transform((v, ctx) => {
    try {
      return normalizarRut(v);
    } catch (e: any) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: e.message ?? 'RUT inválido' });
      return z.NEVER;
    }
  }),
  nombres: texto(2, 80),
  apellidos: texto(2, 80),
  fechaNacimiento: fecha,
  direccion: opcional(160),
  comuna: opcional(80),
  email: z
    .string()
    .trim()
    .email()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  telefono: opcional(30),
  afp: opcional(40),
  salud: opcional(40),
  banco: opcional(60),
  tipoCuenta: opcional(40),
  cuentaBancaria: opcional(40),
  cargoId: z.string().uuid().optional(),
  instalacionId: z.string().uuid().optional(),
  supervisorId: z.string().uuid().optional(),
  fechaIngreso: z.coerce.date(),
  fechaTermino: fecha,
  estado: z.enum(ESTADOS_TRABAJADOR).default('ACTIVO'),
  observaciones: opcional(1000),
});
export type CrearTrabajadorDTO = z.infer<typeof crearTrabajadorSchema>;

/** En edición todo es opcional salvo lo que se envíe, que se valida igual. */
export const editarTrabajadorSchema = crearTrabajadorSchema.partial();

// ─── Organización ───────────────────────────────────────────────────────────

export const instalacionSchema = z.object({
  nombre: texto(2, 120),
  cliente: opcional(120),
  direccion: opcional(160),
  comuna: opcional(80),
  turnos: opcional(40),
  /** Oficina administrativa / central: sin "Cliente" ni turnos, y destacada. */
  administrativa: z.boolean().default(false),
  activa: z.boolean().default(true),
});

export const cargoSchema = z.object({
  nombre: texto(2, 120),
  familia: opcional(80),
  requiereOs10: z.boolean().default(false),
  // "Renta base" se retiró de la plataforma: la columna `cargos.rentaBase`
  // sigue en la base pero no se acepta ni se muestra.
  tiposObligatorios: z.array(z.string().trim().max(40)).max(20).default([]),
});

export const tipoDocumentoSchema = z.object({
  /** Estable y legible: es lo que usan informes y reglas por cargo. */
  clave: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_]+$/, 'Solo minúsculas, números y guion bajo'),
  nombre: texto(2, 120),
  categoria: texto(2, 60),
  requiereVencimiento: z.boolean().default(true),
  /** "Renovable": lleva avisos pero la fecha de vencimiento no es obligatoria. */
  vencimientoOpcional: z.boolean().default(false),
  obligatorio: z.boolean().default(false),
  critico: z.boolean().default(false),
  diasAlerta: diasAlertaSchema.default([60, 30, 15, 7, 1]),
  activo: z.boolean().default(true),
  /** Se solicita cada mes (asistencia, liquidación, Previred): un documento por período. */
  periodico: z.boolean().default(false),
  /** IDs de instalaciones que exigen este tipo a su dotación. */
  instalacionesSolicitan: z.array(z.string().uuid()).max(500).default([]),
});

export const editarTipoDocumentoSchema = tipoDocumentoSchema.partial().omit({ clave: true });

// ─── Administración ─────────────────────────────────────────────────────────

/** La contraseña la fija el administrador al invitar; no hay correo transaccional. */
export const claveUsuarioSchema = z
  .string()
  .trim()
  .min(12, 'Mínimo 12 caracteres')
  .max(128)
  .regex(/[A-Za-z]/, 'Debe incluir letras')
  .regex(/\d/, 'Debe incluir números');

export const crearUsuarioSchema = z.object({
  nombre: texto(2, 120),
  email: z.string().trim().toLowerCase().email(),
  rolId: z.string().uuid(),
  // Opcional: si no viene, el endpoint genera una temporal y la devuelve una vez.
  password: claveUsuarioSchema.optional(),
});

export const editarUsuarioSchema = z.object({
  nombre: texto(2, 120).optional(),
  rolId: z.string().uuid().optional(),
  activo: z.boolean().optional(),
});

export const cambiarClaveUsuarioSchema = z.object({
  password: claveUsuarioSchema,
});

export const rolSchema = z.object({
  nombre: texto(2, 60),
  descripcion: opcional(200),
});

export const permisosDeRolSchema = z.object({
  permisos: z.array(z.string().trim().max(40)).max(64),
});

/**
 * Configuración del tenant. Se guarda en `tenants.config` (jsonb) en vez de
 * crear una tabla de ajustes: son pocos, cambian juntos y así no hay migración
 * cada vez que aparece una política nueva.
 */
export const configuracionSchema = z.object({
  empresa: z
    .object({
      nombre: texto(2, 160).optional(),
      rut: opcional(20),
      giro: opcional(160),
      resolucionOs10: opcional(60),
      /** Firma en los documentos generados. */
      representante: opcional(120),
      representanteRut: opcional(20),
    })
    .default({}),
  seguridad: z
    .object({
      restringirIp: z.boolean().default(false),
      cerrarSesionInactiva: z.boolean().default(true),
      auditarDescargas: z.boolean().default(true),
    })
    .default({}),
});
export type ConfiguracionDTO = z.infer<typeof configuracionSchema>;

// ─── Consultas ──────────────────────────────────────────────────────────────

export const buscarSchema = z.object({
  q: z.string().trim().min(1).max(120),
  limite: z.coerce.number().int().min(1).max(20).default(5),
});

export const bitacoraSchema = z.object({
  entidad: z.string().trim().max(40).optional(),
  q: z.string().trim().max(120).optional(),
  desde: fecha,
  hasta: fecha,
  limite: z.coerce.number().int().min(1).max(500).default(200),
});
export type BitacoraDTO = z.infer<typeof bitacoraSchema>;
