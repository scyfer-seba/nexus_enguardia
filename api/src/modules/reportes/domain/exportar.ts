import { formatearRut } from '../../../../packages/domain/rut';

/**
 * Exportador CSV — puro, sin infraestructura.
 *
 * Dos reglas de seguridad, ambas obligatorias:
 *
 * 1. Neutralizar inyección de fórmulas: cualquier celda de texto que empiece
 *    por `=`, `+`, `-`, `@`, tab o retorno de carro se antepone con `'`. Sin
 *    esto, un nombre de trabajador manipulado ejecuta un comando al abrir el
 *    reporte en Excel.
 * 2. El RUT va SIEMPRE como texto explícito (con puntos), o Excel lo destroza
 *    en notación científica.
 *
 * Formato: `;` como separador, BOM UTF-8 y CRLF — mismo criterio que el informe
 * de `personal.controller.ts`, porque lo abre la misma persona en el mismo Excel.
 */

export type TipoColumna = 'texto' | 'numero' | 'fecha' | 'rut';

const PELIGROSO = /^[=+\-@\t\r]/;

/** Escapa una celda ya renderizada a string. */
export function escaparCelda(valor: string): string {
  const limpio = PELIGROSO.test(valor) ? `'${valor}` : valor;
  return /[";\r\n]/.test(limpio) ? `"${limpio.replace(/"/g, '""')}"` : limpio;
}

/** Renderiza un valor crudo según el tipo de columna, antes de escaparlo. */
export function renderizarValor(valor: unknown, tipo: TipoColumna): string {
  if (valor === null || valor === undefined) return '';
  if (tipo === 'numero') return typeof valor === 'number' ? String(valor) : String(Number(valor) || 0);
  if (tipo === 'fecha') {
    const d = valor instanceof Date ? valor : new Date(String(valor));
    return Number.isNaN(+d) ? '' : d.toISOString().slice(0, 10);
  }
  if (tipo === 'rut') {
    try {
      return formatearRut(String(valor));
    } catch {
      return String(valor);
    }
  }
  return String(valor);
}

export function celda(valor: unknown, tipo: TipoColumna): string {
  return escaparCelda(renderizarValor(valor, tipo));
}

export interface ColumnaCsv {
  clave: string;
  etiqueta: string;
  tipo: TipoColumna;
  totaliza?: 'suma' | 'conteo';
}

export function generarCsv(columnas: ColumnaCsv[], filas: Record<string, unknown>[]): string {
  const cabecera = columnas.map((c) => escaparCelda(c.etiqueta)).join(';');
  const cuerpo = filas.map((f) => columnas.map((c) => celda(f[c.clave], c.tipo)).join(';'));

  // Fila de totales solo si alguna columna la pide.
  const hayTotales = columnas.some((c) => c.totaliza);
  const lineas = [cabecera, ...cuerpo];
  if (hayTotales) {
    const total = columnas.map((c, i) => {
      if (i === 0) return escaparCelda('TOTAL');
      if (c.totaliza === 'suma') {
        return escaparCelda(String(filas.reduce((s, f) => s + (Number(f[c.clave]) || 0), 0)));
      }
      if (c.totaliza === 'conteo') return escaparCelda(String(filas.length));
      return '';
    });
    lineas.push(total.join(';'));
  }
  return '﻿' + lineas.join('\r\n');
}

/** Totales por columna, para que la pantalla los muestre destacados. */
export function totalesDe(columnas: ColumnaCsv[], filas: Record<string, unknown>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of columnas) {
    if (c.totaliza === 'suma') out[c.clave] = filas.reduce((s, f) => s + (Number(f[c.clave]) || 0), 0);
    else if (c.totaliza === 'conteo') out[c.clave] = filas.length;
  }
  return out;
}
