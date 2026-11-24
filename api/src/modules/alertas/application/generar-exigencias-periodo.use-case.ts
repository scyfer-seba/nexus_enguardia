import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';

/**
 * Feriados de Chile en que NO es día hábil. Hay que revisarlos cada año.
 * ponytail: lista fija; si falta uno, la exigencia sale un día después, no se pierde.
 */
const FERIADOS = new Set([
  '2026-01-01', '2026-04-03', '2026-04-04', '2026-05-01', '2026-05-21', '2026-06-21', '2026-06-29', '2026-07-16',
  '2026-08-15', '2026-09-18', '2026-09-19', '2026-10-12', '2026-10-31', '2026-11-01', '2026-12-08', '2026-12-25',
  '2027-01-01', '2027-03-26', '2027-03-27', '2027-05-01', '2027-05-21', '2027-06-21', '2027-06-28', '2027-07-16',
  '2027-08-15', '2027-09-17', '2027-09-18', '2027-10-11', '2027-10-31', '2027-11-01', '2027-12-08', '2027-12-25',
]);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const esHabil = (d: Date) => d.getUTCDay() % 6 !== 0 && !FERIADOS.has(iso(d)); // 0 = domingo, 6 = sábado

/** Primer día hábil del mes (anio, mes 1-12), como fecha UTC a medianoche. */
export function primerDiaHabil(anio: number, mes: number): Date {
  const d = new Date(Date.UTC(anio, mes - 1, 1));
  while (!esHabil(d)) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

/**
 * Período que corresponde pedir en `hoy` (fecha de Chile, a medianoche UTC): el mes anterior,
 * desde el primer día hábil del mes en curso. Antes de ese día no se pide nada (null).
 */
export function periodoAPedir(hoy: Date): { periodo: string; finDePeriodo: string } | null {
  if (hoy < primerDiaHabil(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1)) return null;
  const fin = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 0)); // último día del mes anterior
  return { periodo: iso(fin).slice(0, 7), finDePeriodo: iso(fin) };
}

/**
 * Genera la exigencia mensual de los tipos periódicos (asistencia, liquidación, Previred) para
 * cada trabajador activo, desde el primer día hábil del mes. Es idempotente y se pone al día sola:
 * si la API estuvo apagada ese día, lo genera en la primera pasada posterior; los trabajadores
 * que ingresan después reciben la del mes anterior solo si ya estaban contratados al cierre.
 * Una exigencia está pendiente mientras no exista el documento de ese trabajador, tipo y período.
 */
@Injectable()
export class GenerarExigenciasPeriodoUseCase {
  private readonly log = new Logger(GenerarExigenciasPeriodoUseCase.name);

  constructor(private readonly prisma: PrismaService) {}

  async ejecutar(tenantId: string, ahora = new Date()) {
    const fechaChile = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora); // AAAA-MM-DD
    const pedir = periodoAPedir(new Date(`${fechaChile}T00:00:00Z`));
    if (!pedir) return 0;

    return this.prisma.enTenant(async (tx) => {
      const n = await tx.$executeRaw`
        INSERT INTO exigencias_periodo ("tenantId", "trabajadorId", "tipoDocumentoId", periodo)
        SELECT ${tenantId}::uuid, t.id, td.id, ${pedir.periodo}
          FROM trabajadores t
          CROSS JOIN tipos_documento td
         WHERE t."deletedAt" IS NULL AND t."fechaIngreso" <= ${pedir.finDePeriodo}::date
           -- Activos, y desvinculados solo si trabajaron en ese período (término dentro o después de él).
           AND (t.estado IN ('ACTIVO', 'LICENCIA') OR (t.estado = 'FINIQUITADO' AND t."fechaTermino" IS NOT NULL))
           AND (t."fechaTermino" IS NULL OR t."fechaTermino" >= date_trunc('month', ${pedir.finDePeriodo}::date))
           AND td.periodico AND td.activo
        ON CONFLICT DO NOTHING`;
      if (n) this.log.log(`Exigencias de ${pedir.periodo} generadas: ${n}`);
      return n;
    }, tenantId);
  }
}
