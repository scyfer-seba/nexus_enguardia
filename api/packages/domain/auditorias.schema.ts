/**
 * Contrato compartido del módulo Auditorías.
 */
import { z } from 'zod';

export const TIPOS_AUDITORIA = ['INTERNA', 'EXTERNA', 'CERTIFICACION', 'CLIENTE', 'AUTORIDAD'] as const;
export const ESTADOS_MANUALES_REQUISITO = ['COMPLETADO', 'EN_PROCESO', 'NO_APLICA'] as const;

export const crearAuditoriaSchema = z.object({
  codigo: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .transform((s) => s.toUpperCase()),
  nombre: z.string().trim().min(3).max(160),
  tipo: z.enum(TIPOS_AUDITORIA),
  fecha: z.coerce.date(),
  responsableId: z.string().uuid(),
  lugar: z.string().trim().max(160).optional(),
  alcance: z.string().trim().max(1000).optional(),
});
export type CrearAuditoriaDTO = z.infer<typeof crearAuditoriaSchema>;

export const listarAuditoriasSchema = z.object({
  cerrada: z.coerce.boolean().optional(),
  tipo: z.enum(TIPOS_AUDITORIA).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});
export type ListarAuditoriasDTO = z.infer<typeof listarAuditoriasSchema>;

/** Proceso de auditoría: se autogenera un requisito por cada documento SGI vigente. */
export const crearProcesoSgiSchema = z.object({
  codigo: z.string().trim().min(2).max(30).transform((s) => s.toUpperCase()),
  nombre: z.string().trim().min(3).max(160),
  fecha: z.coerce.date(),
});
export type CrearProcesoSgiDTO = z.infer<typeof crearProcesoSgiSchema>;

/** Alta o reemplazo de un requisito y sus documentos SGI vinculados. */
export const fijarRequisitoSchema = z.object({
  id: z.string().uuid().optional(),
  nombre: z.string().trim().min(3).max(200),
  criticidad: z.coerce.number().int().min(1).max(3).default(1),
  estadoManual: z.enum(ESTADOS_MANUALES_REQUISITO).nullish(),
  documentosEsperados: z.coerce.number().int().min(0).max(50).default(1),
  documentosSgi: z.array(z.string().uuid()).max(50).default([]),
});
export type FijarRequisitoDTO = z.infer<typeof fijarRequisitoSchema>;
