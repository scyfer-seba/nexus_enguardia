import { describe, expect, it } from 'vitest';
import { agrupar, fechasSugeridas, puntajes, ruts } from '../packages/domain/clasificar';

describe('clasificador de documentos', () => {
  it('reconoce tipos por palabras clave', () => {
    expect(puntajes('FINIQUITO DE CONTRATO DE TRABAJO ... término de la relación laboral')[0].clave).toBe('finiquito');
    expect(puntajes('CERTIFICADO CURSO DE FORMACIÓN GUARDIA DE SEGURIDAD OS-10 APROBADO')[0].clave).toBe('os10');
    expect(puntajes('REGISTRO DE ENTREGA DE ELEMENTOS DE PROTECCIÓN PERSONAL (EPP)')[0].clave).toBe('epp');
    expect(puntajes('ANEXO DE VINCULACIÓN entre ENGUARDIA y el trabajador')[0].clave).toBe('anexo_vinculacion');
  });
  it('extrae RUT válidos y descarta inválidos', () => {
    expect(ruts('RUT: 11.111.111-1 y 77.775.503-K, falso 12.345.678-0')).toEqual(['11111111-1', '77775503-K']);
  });
  it('sugiere fechas por etiqueta', () => {
    expect(fechasSugeridas('Fecha de emisión: 12/03/2025. Válido hasta 12-03-2028')).toEqual({ emision: '2025-03-12', vencimiento: '2028-03-12' });
    expect(fechasSugeridas('Talca, 5 de octubre de 2026', '2026-11-25').emision).toBe('2026-10-05');
    expect(fechasSugeridas('FECHA DE EMISION 14 OCT 2025 FECHA DE VENCIMIENTO 13 MAYO 2029').vencimiento).toBe('2029-05-13');
  });
  it('separa un escaneo en documentos por tipo y persona', () => {
    const trab = (r: string) => ['11111111-1', '22222222-2'].includes(r);
    const g = agrupar([
      { texto: 'CONTRATO DE TRABAJO EMPLEADOR TRABAJADOR RUT 11.111.111-1', ocr: true },
      { texto: 'cláusulas ... firma', ocr: true },
      { texto: 'ANEXO DE VINCULACION RUT 11.111.111-1', ocr: true },
      { texto: 'CONTRATO DE TRABAJO EMPLEADOR TRABAJADOR RUT 11.819.776-3', ocr: true },
    ], trab);
    expect(g.map((x) => [x.desde, x.hasta, x.clave, x.ruts.join()])).toEqual([
      [0, 1, 'contrato', '11111111-1'], [2, 2, 'anexo_vinculacion', '11111111-1'], [3, 3, 'contrato', '22222222-2'],
    ]);
  });
});
