/**
 * Pruebas del dominio de Auditorías: el estado de un requisito SIEMPRE se
 * calcula. Funciones puras, sin BD.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { estadoRequisito, nivelPreparacion, type RequisitoConDocs } from '../src/modules/auditorias/domain/preparacion';

const AUDITORIA = new Date(2025, 5, 1);

const doc = (over: Partial<RequisitoConDocs['documentos'][number]> = {}) => ({
  estadoSgi: 'VIGENTE',
  aprobadoPorId: '00000000-0000-4000-8000-00000000000a',
  fechaRevision: new Date(2026, 0, 1),
  ...over,
});

const req = (over: Partial<RequisitoConDocs> = {}): RequisitoConDocs => ({
  estadoManual: null,
  documentosEsperados: 1,
  documentos: [doc()],
  ...over,
});

describe('estadoRequisito', () => {
  it('NO_APLICA manual gana sobre todo', () => {
    expect(estadoRequisito(req({ estadoManual: 'NO_APLICA', documentos: [] }), AUDITORIA)).toBe('NO_APLICA');
  });

  it('faltan documentos ⇒ PENDIENTE', () => {
    expect(estadoRequisito(req({ documentosEsperados: 2, documentos: [doc()] }), AUDITORIA)).toBe('PENDIENTE');
  });

  it('evidencia OBSOLETA o NO_CONFORME ⇒ NO_CONFORME aunque esté marcado COMPLETADO', () => {
    expect(
      estadoRequisito(req({ estadoManual: 'COMPLETADO', documentos: [doc({ estadoSgi: 'OBSOLETO' })] }), AUDITORIA),
    ).toBe('NO_CONFORME');
    expect(
      estadoRequisito(req({ estadoManual: 'COMPLETADO', documentos: [doc({ estadoSgi: 'NO_CONFORME' })] }), AUDITORIA),
    ).toBe('NO_CONFORME');
  });

  it('evidencia sin aprobar ⇒ NO_CONFORME', () => {
    expect(
      estadoRequisito(req({ estadoManual: 'COMPLETADO', documentos: [doc({ estadoSgi: 'EN_REVISION', aprobadoPorId: null })] }), AUDITORIA),
    ).toBe('NO_CONFORME');
  });

  it('documento que caduca ANTES de la auditoría ⇒ NO_CONFORME aunque hoy esté vigente', () => {
    // El documento está VIGENTE y aprobado, pero su revisión vence el 2025-05-25,
    // una semana antes de la auditoría del 2025-06-01.
    const r = req({
      estadoManual: 'COMPLETADO',
      documentos: [doc({ estadoSgi: 'VIGENTE', fechaRevision: new Date(2025, 4, 25) })],
    });
    expect(estadoRequisito(r, AUDITORIA)).toBe('NO_CONFORME');
  });

  it('evidencia sana + COMPLETADO manual ⇒ COMPLETADO; sin marca ⇒ EN_PROCESO', () => {
    expect(estadoRequisito(req({ estadoManual: 'COMPLETADO' }), AUDITORIA)).toBe('COMPLETADO');
    expect(estadoRequisito(req({ estadoManual: null }), AUDITORIA)).toBe('EN_PROCESO');
  });
});

describe('nivelPreparacion', () => {
  it('pondera por criticidad: un crítico pesa el triple que uno menor', () => {
    // 1 crítico (peso 3) COMPLETADO + 1 menor (peso 1) PENDIENTE ⇒ 3 / 4 = 75%.
    const n = nivelPreparacion([
      { estado: 'COMPLETADO', criticidad: 3 },
      { estado: 'PENDIENTE', criticidad: 1 },
    ]);
    expect(n).toBe(75);
  });

  it('EN_PROCESO vale medio punto', () => {
    expect(nivelPreparacion([{ estado: 'EN_PROCESO', criticidad: 1 }])).toBe(50);
  });

  it('NO_APLICA no cuenta; sin requisitos ponderables ⇒ 100', () => {
    expect(nivelPreparacion([{ estado: 'NO_APLICA', criticidad: 2 }])).toBe(100);
    expect(nivelPreparacion([])).toBe(100);
  });

  it('acota la criticidad a [1,3]', () => {
    // criticidad 9 se trata como 3; criticidad 0 como 1.
    const a = nivelPreparacion([{ estado: 'COMPLETADO', criticidad: 9 }, { estado: 'PENDIENTE', criticidad: 0 }]);
    expect(a).toBe(75);
  });
});
