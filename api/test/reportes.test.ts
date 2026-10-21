/**
 * Pruebas del dominio de Reportes: el exportador CSV. Dos reglas de seguridad
 * obligatorias — neutralizar fórmulas y tratar el RUT como texto.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { escaparCelda, celda, renderizarValor, generarCsv } from '../src/modules/reportes/domain/exportar';

describe('neutralización de inyección de fórmulas', () => {
  it('antepone comilla a las celdas que empiezan por = + - @ tab o CR', () => {
    expect(escaparCelda('=SUM(A1:A9)')).toBe(`'=SUM(A1:A9)`);
  });

  it('un nombre manipulado no ejecuta nada al abrir en Excel', () => {
    expect(celda('=cmd|/c calc', 'texto')).toBe(`'=cmd|/c calc`);
    expect(celda('+1234', 'texto')).toBe(`'+1234`);
    expect(celda('-1+1', 'texto')).toBe(`'-1+1`);
    expect(celda('@import', 'texto')).toBe(`'@import`);
    expect(celda('\tini', 'texto')).toBe(`'\tini`);
    // fórmula que además trae ';' se antepone Y se entrecomilla
    expect(celda('=A1;B2', 'texto')).toBe(`"'=A1;B2"`);
  });

  it('entrecomilla y duplica comillas cuando hay ; " o salto de línea', () => {
    expect(escaparCelda('Pérez; Juan')).toBe('"Pérez; Juan"');
    expect(escaparCelda('dijo "hola"')).toBe('"dijo ""hola"""');
  });

  it('un texto inocuo no se toca', () => {
    expect(escaparCelda('Ana Pérez')).toBe('Ana Pérez');
  });
});

describe('RUT como texto', () => {
  it('se formatea con puntos para que Excel no lo lea como número', () => {
    expect(renderizarValor('123456785', 'rut')).toBe('12.345.678-5');
    expect(renderizarValor('12345678-5', 'rut')).toBe('12.345.678-5');
  });
});

describe('tipos de columna', () => {
  it('número se emite como número; fecha como ISO corto', () => {
    expect(renderizarValor(0, 'numero')).toBe('0');
    expect(renderizarValor('3', 'numero')).toBe('3');
    expect(renderizarValor(new Date('2025-06-01T12:00:00Z'), 'fecha')).toBe('2025-06-01');
    expect(renderizarValor(null, 'fecha')).toBe('');
  });
});

describe('generarCsv', () => {
  const columnas = [
    { clave: 'nombre', etiqueta: 'Trabajador', tipo: 'texto' as const },
    { clave: 'vencidos', etiqueta: 'Vencidos', tipo: 'numero' as const, totaliza: 'suma' as const },
  ];

  it('lleva BOM, CRLF y fila de totales al final', () => {
    const csv = generarCsv(columnas, [
      { nombre: 'Ana', vencidos: 2 },
      { nombre: 'Beto', vencidos: 3 },
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lineas = csv.slice(1).split('\r\n');
    expect(lineas[0]).toBe('Trabajador;Vencidos');
    expect(lineas[1]).toBe('Ana;2');
    expect(lineas[3]).toBe('TOTAL;5');
  });

  it('sin columnas totalizadas no agrega fila de totales', () => {
    const csv = generarCsv([{ clave: 'a', etiqueta: 'A', tipo: 'texto' as const }], [{ a: 'x' }]);
    expect(csv.slice(1).split('\r\n')).toHaveLength(2);
  });
});
