import { ErrorDominio } from '../../documentos/domain/documento';

/**
 * Reglas de negocio de la generación documental — puras, sin infraestructura.
 *
 * - Ninguna variable que ya exista en el sistema (`employee.rut`,
 *   `employee.nombreCompleto`…) se le vuelve a pedir al usuario. Solo se piden
 *   las declaradas `origen: 'manual'`.
 * - Si falta una variable obligatoria, la generación se rechaza —no se emite un
 *   documento con un `{{MARCADOR}}` visible—, salvo que se pida explícitamente
 *   un borrador (`permitirSinResolver: true`).
 * - Una cláusula/variable marcada `requiereRevisionHumana` bloquea la emisión
 *   automática: el documento nace como BORRADOR.
 */

export type OrigenVariable = 'sistema' | 'manual';

export interface DeclaracionVariable {
  clave: string;
  origen: OrigenVariable;
  obligatoria?: boolean;
  requiereRevisionHumana?: boolean;
  /** Ruta del dato de sistema, p. ej. `employee.rut`. Por omisión, la propia clave. */
  fuente?: string;
}

export interface Resolucion {
  valores: Record<string, string>;
  detalle: { clave: string; valor: string | null; origen: OrigenVariable; resuelta: boolean }[];
  faltantesObligatorias: string[];
  requiereRevisionHumana: boolean;
}

export function resolverVariables(
  declaradas: DeclaracionVariable[],
  datosSistema: Record<string, unknown>,
  datosManuales: Record<string, unknown>,
): Resolucion {
  const valores: Record<string, string> = {};
  const detalle: Resolucion['detalle'] = [];
  const faltantesObligatorias: string[] = [];
  let requiereRevisionHumana = false;

  for (const d of declaradas) {
    if (d.requiereRevisionHumana) requiereRevisionHumana = true;

    const crudo =
      d.origen === 'sistema'
        ? leerRuta(datosSistema, d.fuente ?? d.clave)
        : datosManuales[d.clave];

    const resuelta = crudo !== undefined && crudo !== null && String(crudo).trim() !== '';
    if (resuelta) valores[d.clave] = String(crudo);
    else if (d.obligatoria) faltantesObligatorias.push(d.clave);

    detalle.push({
      clave: d.clave,
      valor: resuelta ? String(crudo) : null,
      origen: d.origen,
      resuelta,
    });
  }

  return { valores, detalle, faltantesObligatorias, requiereRevisionHumana };
}

/**
 * Decide el estado inicial y si la generación procede.
 * `permitirSinResolver` permite un borrador con marcadores sin sustituir.
 */
export function evaluarGeneracion(
  resolucion: Resolucion,
  permitirSinResolver: boolean,
): { estado: 'BORRADOR'; puedeEmitirse: boolean } {
  if (resolucion.faltantesObligatorias.length && !permitirSinResolver) {
    throw new ErrorDominio(
      'variables_obligatorias_faltantes',
      `Faltan variables obligatorias: ${resolucion.faltantesObligatorias.join(', ')}. ` +
        'Pide un borrador explícito (permitirSinResolver) si quieres generarlo igual.',
    );
  }
  // Un documento generado nace SIEMPRE como BORRADOR; emitirlo es un paso
  // aparte (GEN_EMITIR) que se bloquea si requiere revisión humana o si quedan
  // variables obligatorias sin resolver.
  const puedeEmitirse =
    !resolucion.requiereRevisionHumana && resolucion.faltantesObligatorias.length === 0;
  return { estado: 'BORRADOR', puedeEmitirse };
}

/** Lee `a.b.c` de un objeto anidado; devuelve undefined si el camino se corta. */
function leerRuta(obj: Record<string, unknown>, ruta: string): unknown {
  return ruta.split('.').reduce<unknown>((acc, k) => {
    if (acc && typeof acc === 'object' && k in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[k];
    }
    return undefined;
  }, obj);
}
