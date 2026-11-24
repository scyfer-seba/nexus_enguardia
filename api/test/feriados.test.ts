import { describe, expect, it } from 'vitest';
import { diaAvisoLicencia, terminoLicencia } from '../packages/domain/feriados';

describe('aviso de término de licencia', () => {
  it('día hábil normal: el día anterior', () => expect(diaAvisoLicencia('2026-11-26')).toBe('2026-11-25')); // jue → mié
  it('termina sábado: avisa viernes', () => expect(diaAvisoLicencia('2026-11-28')).toBe('2026-11-27'));
  it('termina domingo: avisa viernes', () => expect(diaAvisoLicencia('2026-11-29')).toBe('2026-11-27'));
  it('termina lunes: avisa viernes', () => expect(diaAvisoLicencia('2026-11-30')).toBe('2026-11-27'));
  it('salta feriados (Navidad viernes 25-12-2026)', () => expect(diaAvisoLicencia('2026-12-26')).toBe('2026-12-24'));
  it('termina feriado (08-12 martes): avisa lunes', () => expect(diaAvisoLicencia('2026-12-08')).toBe('2026-12-07'));
  it('Fiestas Patrias 2026', () => expect(diaAvisoLicencia('2026-09-21')).toBe('2026-09-17'));
  it('término = inicio + días − 1', () => {
    expect(terminoLicencia('2026-09-20', 30)).toBe('2026-10-19');
    expect(terminoLicencia('2026-11-06', 60)).toBe('2027-01-04');
  });
});
