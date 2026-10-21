import { exito, fallo, type Resultado } from './resultado';

/**
 * Motor legal — función pura, sin Prisma, testeable sin BD.
 *
 * Regla no negociable: ningún valor normativo vive en el código. Todo vive en
 * la tabla `reglas_legales` con `vigenteDesde` / `vigenteHasta`. El código solo
 * sabe **resolver** qué fila aplica a una fecha dada.
 */

export interface ReglaLegal {
  id: string;
  tenantId: string | null;
  codigo: string;
  valor: unknown;
  vigenteDesde: Date;
  vigenteHasta: Date | null;
  requiereRevision: boolean;
  referenciaLegal: string | null;
}

export type ErrorMotorLegal = 'SIN_REGLA_APLICABLE' | 'REGLA_CADUCA_SIN_SUCESORA' | 'REGLA_SIN_APROBAR';

export function resolverRegla(
  reglas: ReglaLegal[],
  codigo: string,
  fecha: Date,
  tenantId: string | null,
): Resultado<ReglaLegal, ErrorMotorLegal> {
  const candidatas = reglas.filter(
    (r) => r.codigo === codigo && (r.tenantId === null || r.tenantId === tenantId),
  );
  const aplicables = candidatas.filter(
    (r) => r.vigenteDesde <= fecha && (!r.vigenteHasta || fecha <= r.vigenteHasta),
  );

  if (aplicables.length === 0) {
    // Distinguir "nunca existió" de "caducó y nadie cargó la sucesora": el
    // segundo caso es un fallo operativo grave, no un dato faltante.
    const huboAntes = candidatas.some((r) => r.vigenteHasta && r.vigenteHasta < fecha);
    return fallo(huboAntes ? 'REGLA_CADUCA_SIN_SUCESORA' : 'SIN_REGLA_APLICABLE');
  }

  // La regla propia del tenant gana sobre la del sistema (tenantId null).
  const elegida = aplicables.find((r) => r.tenantId !== null) ?? aplicables[0];
  return elegida.requiereRevision ? fallo('REGLA_SIN_APROBAR') : exito(elegida);
}
