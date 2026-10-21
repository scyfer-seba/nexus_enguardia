/**
 * Contrato compartido del Generador documental.
 */
import { z } from 'zod';

export const declaracionVariableSchema = z.object({
  clave: z.string().trim().regex(/^[A-Za-z0-9_.]+$/, 'Solo letras, números, punto y guion bajo'),
  origen: z.enum(['sistema', 'manual']),
  obligatoria: z.boolean().default(false),
  requiereRevisionHumana: z.boolean().default(false),
  fuente: z.string().trim().max(80).optional(),
});
export type DeclaracionVariableDTO = z.infer<typeof declaracionVariableSchema>;

export const crearPlantillaSchema = z.object({
  codigo: z.string().trim().min(2).max(40).regex(/^[a-z0-9_]+$/, 'Solo minúsculas, números y guion bajo'),
  nombre: z.string().trim().min(3).max(160),
  tipoDocId: z.string().uuid(),
});

export const subirVersionPlantillaSchema = z.object({
  /** El .docx base en base64. Las plantillas son pequeñas; no se usa subida directa. */
  docxBase64: z.string().min(1),
  variables: z.array(declaracionVariableSchema).max(200).default([]),
});
export type SubirVersionPlantillaDTO = z.infer<typeof subirVersionPlantillaSchema>;

/**
 * Compone una versión de plantilla DENTRO de la plataforma (sin subir .docx).
 * El servidor arma el .docx: logo institucional + título + cuerpo + bloque de
 * firmas estándar. Las variables que declara el usuario son todas `manual`.
 */
export const campoVariableSchema = z.object({
  clave: z.string().trim().regex(/^[A-Z][A-Z0-9_]*$/, 'MAYÚSCULAS, números y guion bajo. Ej: SUELDO_BASE').max(40),
  etiqueta: z.string().trim().min(2).max(80),
  obligatoria: z.boolean().default(true),
});
export const componerPlantillaSchema = z.object({
  titulo: z.string().trim().min(3).max(160),
  cuerpo: z.string().min(1).max(20_000),
  variables: z.array(campoVariableSchema).max(60).default([]),
});
export type ComponerPlantillaDTO = z.infer<typeof componerPlantillaSchema>;

export const generarSchema = z.object({
  templateVersionId: z.string().uuid(),
  trabajadorId: z.string().uuid(),
  datosManuales: z.record(z.string().max(2000)).default({}),
  permitirSinResolver: z.boolean().default(false),
});
export type GenerarDTO = z.infer<typeof generarSchema>;
