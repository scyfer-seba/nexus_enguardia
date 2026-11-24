/**
 * Feriados legales nacionales de Chile (irrenunciables y trasladados ya aplicados).
 * ponytail: lista fija; agregar el año siguiente cada diciembre (y feriados nuevos por ley o elecciones).
 * Si una fecha cae fuera de los años listados, solo se descuentan sábados y domingos.
 */
export const FERIADOS = new Set([
  // 2026
  '2026-01-01', '2026-04-03', '2026-04-04', '2026-05-01', '2026-05-21', '2026-06-21', '2026-06-29', '2026-07-16',
  '2026-08-15', '2026-09-18', '2026-09-19', '2026-10-12', '2026-10-31', '2026-11-01', '2026-12-08', '2026-12-25',
  // 2027
  '2027-01-01', '2027-03-26', '2027-03-27', '2027-05-01', '2027-05-21', '2027-06-21', '2027-06-28', '2027-07-16',
  '2027-08-15', '2027-09-18', '2027-09-19', '2027-10-11', '2027-10-31', '2027-11-01', '2027-12-08', '2027-12-25',
]);

const dia = (iso: string) => new Date(iso + 'T12:00:00Z');
const iso = (d: Date) => d.toISOString().slice(0, 10);

export const esHabil = (fecha: string) => {
  const s = dia(fecha).getUTCDay();
  return s !== 0 && s !== 6 && !FERIADOS.has(fecha);
};

/** Último día hábil ANTES del término: el día del aviso «falta 1 día». */
export function diaAvisoLicencia(termino: string): string {
  const d = dia(termino);
  do d.setUTCDate(d.getUTCDate() - 1); while (!esHabil(iso(d)));
  return iso(d);
}

/** Término de una licencia: el último día de reposo (inicio + días − 1). */
export function terminoLicencia(inicio: string, dias: number): string {
  const d = dia(inicio);
  d.setUTCDate(d.getUTCDate() + dias - 1);
  return iso(d);
}
