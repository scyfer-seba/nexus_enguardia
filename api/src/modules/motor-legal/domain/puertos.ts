import type { ReglaLegal } from './motor-legal';

export const REGLA_LEGAL_REPO = Symbol('ReglaLegalRepositorio');

export interface ReglaLegalRepositorio {
  /** Todas las reglas de un código: las del sistema (tenantId null) y las del tenant. */
  porCodigo(codigo: string): Promise<ReglaLegal[]>;
  listar(codigo?: string): Promise<(ReglaLegal & { aprobadaEn: Date | null })[]>;
  crear(datos: {
    id: string;
    codigo: string;
    valor: unknown;
    vigenteDesde: Date;
    vigenteHasta: Date | null;
    referenciaLegal: string | null;
  }): Promise<void>;
  porId(id: string): Promise<(ReglaLegal & { aprobadaEn: Date | null }) | null>;
  aprobar(id: string, aprobadaPorId: string): Promise<void>;
}
