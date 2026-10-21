/**
 * RUT chileno.
 *
 * Se normaliza SIEMPRE antes de persistir: sin puntos, con guion y con la K
 * en mayúscula. Guardar "12.345.678-9" y "12345678-9" como filas distintas es
 * el clásico que rompe el índice único y termina con dos fichas para la misma
 * persona.
 */

/** Deja el RUT en forma canónica: 12345678-9. Lanza si es inválido. */
export function normalizarRut(entrada: string): string {
  const limpio = (entrada ?? '').toUpperCase().replace(/[^0-9K]/g, '');
  if (limpio.length < 2) throw new Error('RUT demasiado corto');

  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  if (!/^\d+$/.test(cuerpo)) throw new Error('El cuerpo del RUT solo admite dígitos');
  if (dv !== digitoVerificador(cuerpo)) throw new Error('El dígito verificador no corresponde');

  return `${cuerpo}-${dv}`;
}

/** ¿Es válido? Versión sin excepciones, para validar formularios. */
export function rutValido(entrada: string): boolean {
  try {
    normalizarRut(entrada);
    return true;
  } catch {
    return false;
  }
}

/** Módulo 11 con serie 2,3,4,5,6,7. */
export function digitoVerificador(cuerpo: string): string {
  let suma = 0;
  let mult = 2;
  for (const c of cuerpo.split('').reverse()) {
    suma += Number(c) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

/** Presentación con puntos para pantallas e informes: 12.345.678-9. */
export function formatearRut(rut: string): string {
  const [cuerpo, dv] = normalizarRut(rut).split('-');
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}
