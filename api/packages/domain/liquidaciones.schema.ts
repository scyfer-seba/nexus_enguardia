/**
 * Contrato del módulo Liquidaciones de sueldo.
 *
 * A propósito NO referencia a `Trabajador`: es un archivo por lote
 * ("LIQUIDACIONES ABRIL 2026"), sin asignar a nadie en particular — el
 * usuario pidió explícitamente que fuera independiente del expediente de
 * personal. Ver GUARDIA-CORE.md.
 */
import { z } from 'zod';

export const crearLoteLiquidacionSchema = z.object({
  nombre: z.string().trim().min(3).max(120),
});
export type CrearLoteLiquidacionDTO = z.infer<typeof crearLoteLiquidacionSchema>;

/** Formatos esperados para una liquidación: PDF o una foto/escaneo. */
export const MIME_LIQUIDACION = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const subirArchivoLiquidacionSchema = z.object({
  /** El archivo en base64 (sin el prefijo data:). */
  base64: z.string().min(1).max(20_000_000),
  nombre: z.string().trim().min(1).max(200),
  mime: z.enum(MIME_LIQUIDACION),
});
export type SubirArchivoLiquidacionDTO = z.infer<typeof subirArchivoLiquidacionSchema>;
