/**
 * Preparación de una auditoría — funciones puras, sin Prisma, testeables sin BD.
 *
 * Regla central del módulo: el estado de un requisito **se calcula, nunca se
 * declara**. Un requisito con evidencia adjunta cuyo documento del SGI está
 * OBSOLETO, NO_CONFORME o sin aprobar se degrada a NO_CONFORME **aunque un
 * usuario lo haya marcado como completado**. Y —el punto que de verdad
 * importa—: si el documento sigue vigente hoy pero su fecha de revisión es
 * anterior a la fecha de la auditoría, el requisito también se degrada: un
 * documento que caduca la semana antes de la auditoría no sirve el día de la
 * auditoría, aunque hoy esté en verde.
 *
 * Adaptación al SGI (ver plan, desviación 4): el prompt habla de documentos con
 * `estado ∈ {VENCIDO, OBSOLETO, NO_CONFORME}` y un booleano `aprobado`. En este
 * proyecto la evidencia es un `DocumentoSgi`, cuyo equivalente a "vencido" es
 * el estado `NO_CONFORME` (vencido de revisión) y cuyo "aprobado" es tener
 * `aprobadoPorId` registrado. La fecha de corte es `fechaRevision`.
 */

export type EstadoRequisito = 'COMPLETADO' | 'EN_PROCESO' | 'PENDIENTE' | 'NO_CONFORME' | 'NO_APLICA';

export interface DocumentoVinculado {
  estadoSgi: string;
  aprobadoPorId: string | null;
  fechaRevision: Date | null;
}

export interface RequisitoConDocs {
  estadoManual: 'COMPLETADO' | 'EN_PROCESO' | 'NO_APLICA' | null;
  documentosEsperados: number;
  documentos: DocumentoVinculado[];
}

const ESTADOS_SGI_INVALIDOS = ['OBSOLETO', 'NO_CONFORME'];

export function estadoRequisito(r: RequisitoConDocs, fechaAuditoria: Date): EstadoRequisito {
  if (r.estadoManual === 'NO_APLICA') return 'NO_APLICA';
  if (r.documentos.length < r.documentosEsperados) return 'PENDIENTE';

  const invalido = r.documentos.find(
    (d) => ESTADOS_SGI_INVALIDOS.includes(d.estadoSgi) || !d.aprobadoPorId,
  );
  if (invalido) return 'NO_CONFORME';

  const venceAntes = r.documentos.find(
    (d) => d.fechaRevision && d.fechaRevision < fechaAuditoria,
  );
  if (venceAntes) return 'NO_CONFORME';

  return r.estadoManual === 'COMPLETADO' ? 'COMPLETADO' : 'EN_PROCESO';
}

/**
 * El nivel de preparación pondera por criticidad (1-3): un requisito crítico
 * pesa el triple que uno menor, para que el % no se infle con lo fácil.
 * `NO_APLICA` no cuenta; sin requisitos ponderables, la preparación es 100.
 */
export function nivelPreparacion(reqs: { estado: EstadoRequisito; criticidad: number }[]): number {
  const VALOR: Record<EstadoRequisito, number | null> = {
    COMPLETADO: 1,
    EN_PROCESO: 0.5,
    PENDIENTE: 0,
    NO_CONFORME: 0,
    NO_APLICA: null,
  };
  let num = 0;
  let den = 0;
  for (const r of reqs) {
    const v = VALOR[r.estado];
    if (v === null) continue;
    const peso = Math.max(1, Math.min(3, r.criticidad));
    num += peso * v;
    den += peso;
  }
  return den === 0 ? 100 : Math.round((num / den) * 10000) / 100;
}
