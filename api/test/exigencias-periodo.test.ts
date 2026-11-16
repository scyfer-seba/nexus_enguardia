import { describe, expect, it } from 'vitest';
import { periodoAPedir, primerDiaHabil } from '../src/modules/alertas/application/generar-exigencias-periodo.use-case';

const dia = (s: string) => new Date(`${s}T00:00:00Z`);

describe('exigencias por período', () => {
  it('primer día hábil salta fin de semana y feriado', () => {
    expect(primerDiaHabil(2026, 11).toISOString().slice(0, 10)).toBe('2026-11-02'); // 1-nov domingo y feriado
    expect(primerDiaHabil(2026, 1).toISOString().slice(0, 10)).toBe('2026-01-02'); // 1-ene feriado
    expect(primerDiaHabil(2026, 5).toISOString().slice(0, 10)).toBe('2026-05-04'); // 1-may sábado
  });
  it('no pide nada antes del primer día hábil; después pide el mes anterior', () => {
    expect(periodoAPedir(dia('2026-11-01'))).toBeNull();
    expect(periodoAPedir(dia('2026-11-02'))).toEqual({ periodo: '2026-10', finDePeriodo: '2026-10-31' });
    expect(periodoAPedir(dia('2026-11-20'))?.periodo).toBe('2026-10');
    expect(periodoAPedir(dia('2027-01-04'))).toEqual({ periodo: '2026-12', finDePeriodo: '2026-12-31' });
  });
});
