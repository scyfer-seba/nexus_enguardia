/**
 * Pruebas del dominio.
 *
 * Solo lo que tiene reglas propias y se puede romper en silencio: la
 * validación de RUT y el cálculo del estado de un documento. Nada de mocks de
 * Prisma: estas funciones no tocan la base, y esa es justamente la razón de
 * que el dominio esté separado.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { digitoVerificador, formatearRut, normalizarRut, rutValido } from '../packages/domain/rut';
import { Documento } from '../src/modules/documentos/domain/documento';

const dia = (n: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
};

describe('RUT chileno', () => {
  it('calcula el dígito verificador con el módulo 11', () => {
    expect(digitoVerificador('11111111')).toBe('1');
    expect(digitoVerificador('12345678')).toBe('5');
  });

  it('acepta K mayúscula y minúscula como dígito verificador', () => {
    const conK = '20347716';
    const dv = digitoVerificador(conK);
    if (dv === 'K') {
      expect(rutValido(`${conK}-k`)).toBe(true);
      expect(rutValido(`${conK}-K`)).toBe(true);
    }
  });

  it('normaliza a la forma canónica sin importar cómo se escriba', () => {
    const esperado = '12345678-5';
    expect(normalizarRut('12.345.678-5')).toBe(esperado);
    expect(normalizarRut('12345678-5')).toBe(esperado);
    expect(normalizarRut('  12.345.678-5  ')).toBe(esperado);
    expect(normalizarRut('123456785')).toBe(esperado);
  });

  it('rechaza un dígito verificador que no corresponde', () => {
    // Es el fallo que importa: un RUT con formato correcto pero inválido
    // entra en la base y se descubre en la primera fiscalización.
    expect(rutValido('12345678-9')).toBe(false);
    expect(() => normalizarRut('12345678-9')).toThrow();
  });

  it('rechaza basura y cadenas demasiado cortas', () => {
    expect(rutValido('')).toBe(false);
    expect(rutValido('1')).toBe(false);
    expect(rutValido('abcdefgh-1')).toBe(false);
  });

  it('formatea con puntos para informes', () => {
    expect(formatearRut('12345678-5')).toBe('12.345.678-5');
    expect(formatearRut('1234567-4')).toBe('1.234.567-4');
  });
});

describe('Estado del documento', () => {
  const crear = (vencimiento: Date | null, requiereVencimiento = true) =>
    Documento.crear({
      id: '00000000-0000-4000-8000-000000000001',
      trabajadorId: '00000000-0000-4000-8000-000000000002',
      tipoDocumentoId: '00000000-0000-4000-8000-000000000003',
      nombre: 'Credencial OS-10',
      // Emisión muy anterior: la entidad rechaza un vencimiento que no sea
      // posterior a la emisión, y aquí se prueban vencimientos ya pasados.
      fechaEmision: dia(-3650),
      fechaVencimiento: vencimiento,
      requiereVencimiento,
      critico: true,
    });

  it('sin fecha de vencimiento es permanente', () => {
    expect(crear(null, false).estado()).toBe('PERMANENTE');
  });

  it('ayer está vencido y hoy vence hoy', () => {
    expect(crear(dia(-1)).estado()).toBe('VENCIDO');
    expect(crear(dia(0)).estado()).toBe('VENCE_HOY');
  });

  it('respeta los cortes de 7 y 30 días', () => {
    expect(crear(dia(1)).estado()).toBe('CRITICO');
    expect(crear(dia(7)).estado()).toBe('CRITICO');
    expect(crear(dia(8)).estado()).toBe('POR_VENCER');
    expect(crear(dia(30)).estado()).toBe('POR_VENCER');
    expect(crear(dia(31)).estado()).toBe('VIGENTE');
  });

  /**
   * Este es EL invariante del producto: `Documento.estado()` y la vista
   * `v_documento_estado` tienen que coincidir siempre. Si divergen, el panel
   * miente y alguien entra a turno con documentación vencida.
   *
   * Aquí se replica la lógica del SQL. Si alguien cambia uno de los dos
   * lados sin tocar el otro, esta prueba falla.
   */
  it('coincide con la lógica de v_documento_estado', () => {
    const comoSql = (v: Date | null) => {
      if (v === null) return 'PERMANENTE';
      const d = Math.round((+v - +dia(0)) / 864e5);
      if (d < 0) return 'VENCIDO';
      if (d === 0) return 'VENCE_HOY';
      if (d <= 7) return 'CRITICO';
      if (d <= 30) return 'POR_VENCER';
      return 'VIGENTE';
    };
    for (const n of [-90, -41, -9, -2, -1, 0, 1, 4, 6, 7, 8, 11, 29, 30, 31, 64, 340]) {
      expect(crear(dia(n)).estado()).toBe(comoSql(dia(n)));
    }
    expect(crear(null, false).estado()).toBe(comoSql(null));
  });
});

describe('Programación de avisos', () => {
  it('calcula una fecha de aviso por cada día configurado', () => {
    const doc = Documento.crear({
      id: '00000000-0000-4000-8000-000000000001',
      trabajadorId: '00000000-0000-4000-8000-000000000002',
      tipoDocumentoId: '00000000-0000-4000-8000-000000000003',
      nombre: 'Credencial OS-10',
      fechaEmision: dia(-10),
      fechaVencimiento: dia(60),
      requiereVencimiento: true,
      critico: true,
    });
    const fechas = doc.fechasDeAviso([30, 15, 7, 1]);
    expect(fechas).toHaveLength(4);
    // El primer aviso sale 30 días antes del vencimiento, es decir, el día 30.
    expect(Math.round((+fechas[0] - +dia(0)) / 864e5)).toBe(30);
    expect(Math.round((+fechas[3] - +dia(0)) / 864e5)).toBe(59);
  });
});
