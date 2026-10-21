/**
 * Pruebas del dominio del Motor Legal: resolver qué fila normativa aplica a
 * una fecha. Función pura, sin BD.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { resolverRegla, type ReglaLegal } from '../src/modules/motor-legal/domain/motor-legal';

const TENANT = '00000000-0000-4000-8000-0000000000t1';

const regla = (over: Partial<ReglaLegal>): ReglaLegal => ({
  id: crypto.randomUUID(),
  tenantId: null,
  codigo: 'JORNADA_MAX_SEMANAL',
  valor: { horas: 44 },
  vigenteDesde: new Date('2024-04-26'),
  vigenteHasta: new Date('2026-04-25'),
  requiereRevision: false,
  referenciaLegal: 'Ley 21.561',
  ...over,
});

// Tramos reales de la Ley 21.561.
const TRAMOS: ReglaLegal[] = [
  regla({ valor: { horas: 45 }, vigenteDesde: new Date('2000-01-01'), vigenteHasta: new Date('2024-04-25') }),
  regla({ valor: { horas: 44 }, vigenteDesde: new Date('2024-04-26'), vigenteHasta: new Date('2026-04-25') }),
  regla({ valor: { horas: 42 }, vigenteDesde: new Date('2026-04-26'), vigenteHasta: new Date('2028-04-25') }),
  regla({ valor: { horas: 40 }, vigenteDesde: new Date('2028-04-26'), vigenteHasta: null }),
];

describe('resolverRegla', () => {
  it('elige el tramo cuya vigencia contiene la fecha', () => {
    const r = resolverRegla(TRAMOS, 'JORNADA_MAX_SEMANAL', new Date('2025-01-01'), TENANT);
    expect(r.ok && (r.valor.valor as any).horas).toBe(44);
  });

  it('el tramo sin fin de vigencia cubre el futuro', () => {
    const r = resolverRegla(TRAMOS, 'JORNADA_MAX_SEMANAL', new Date('2030-06-01'), TENANT);
    expect(r.ok && (r.valor.valor as any).horas).toBe(40);
  });

  it('sin ninguna regla del código ⇒ SIN_REGLA_APLICABLE', () => {
    const r = resolverRegla(TRAMOS, 'GRATIFICACION_TOPE', new Date('2025-01-01'), TENANT);
    expect(r).toEqual({ ok: false, error: 'SIN_REGLA_APLICABLE' });
  });

  it('hubo regla que caducó y nadie cargó la sucesora ⇒ REGLA_CADUCA_SIN_SUCESORA', () => {
    const soloVieja = [TRAMOS[0]]; // vence 2024-04-25
    const r = resolverRegla(soloVieja, 'JORNADA_MAX_SEMANAL', new Date('2025-01-01'), TENANT);
    expect(r).toEqual({ ok: false, error: 'REGLA_CADUCA_SIN_SUCESORA' });
  });

  it('regla aplicable pero sin aprobar ⇒ REGLA_SIN_APROBAR', () => {
    const sinAprobar = [regla({ requiereRevision: true })];
    const r = resolverRegla(sinAprobar, 'JORNADA_MAX_SEMANAL', new Date('2025-01-01'), TENANT);
    expect(r).toEqual({ ok: false, error: 'REGLA_SIN_APROBAR' });
  });

  it('la regla propia del tenant gana sobre la del sistema', () => {
    const propia = regla({ tenantId: TENANT, valor: { horas: 40 }, requiereRevision: false });
    const r = resolverRegla([TRAMOS[1], propia], 'JORNADA_MAX_SEMANAL', new Date('2025-01-01'), TENANT);
    expect(r.ok && (r.valor.valor as any).horas).toBe(40);
    expect(r.ok && r.valor.tenantId).toBe(TENANT);
  });

  it('ignora la regla de OTRO tenant', () => {
    const otro = regla({ tenantId: 'otro-tenant', valor: { horas: 12 }, requiereRevision: false });
    const r = resolverRegla([otro, TRAMOS[1]], 'JORNADA_MAX_SEMANAL', new Date('2025-01-01'), TENANT);
    expect(r.ok && (r.valor.valor as any).horas).toBe(44);
  });

  it('el límite de vigencia es inclusivo en ambos extremos', () => {
    expect(resolverRegla(TRAMOS, 'JORNADA_MAX_SEMANAL', new Date('2024-04-25'), TENANT).ok).toBe(true);
    expect(resolverRegla(TRAMOS, 'JORNADA_MAX_SEMANAL', new Date('2024-04-26'), TENANT).ok).toBe(true);
  });
});
