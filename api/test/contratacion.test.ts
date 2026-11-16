import { describe, expect, it } from 'vitest';
import { enLetras, fechaLarga, miles, valoresAnexo, valoresContrato } from '../src/modules/contratacion/formato';

describe('formato de contratación', () => {
  it('montos en letras y con puntos, como en la plantilla', () => {
    expect(enLetras(553553)).toBe('quinientos cincuenta y tres mil quinientos cincuenta y tres');
    expect(enLetras(24436)).toBe('veinticuatro mil cuatrocientos treinta y seis');
    expect(enLetras(21000)).toBe('veintiún mil');
    expect(enLetras(1100000)).toBe('un millón cien mil');
    expect(miles(553553)).toBe('553.553');
  });
  it('fechas en palabras', () => {
    expect(fechaLarga('2026-11-16', 'del año')).toBe('16 de noviembre del año 2026');
    expect(fechaLarga('2005-09-23')).toBe('23 de septiembre de 2005');
  });
  it('género según la cédula', () => {
    const base = { rut: '44444444-4', nombres: 'María José', apellidos: 'Soto Rojas', sexo: 'F' as const, nacionalidad: 'Chilena',
      estadoCivil: 'soltero', fechaNacimiento: '1995-04-08', domicilio: 'x', email: 'x', celular: 'x', banco: 'Banco Estado', tipoCuenta: 'cuenta Rut',
      numeroCuenta: '44444444', afp: 'Uno', salud: 'Fonasa', mandante: 'M', proyecto: 'P', direccionServicio: 'D', sueldoBase: 553553,
      locomocion: 24436, colacion: 24436, horario: '19:00 a 07:00 hrs.', fechaContrato: '2026-11-20', fechaIngreso: '2026-11-20', fechaTermino: '2026-12-16' };
    const v = valoresContrato(base);
    expect([v.DON, v.NACIDO, v.ESTADO_CIVIL, v.RUT, v.FECHA_INDUCCION]).toEqual(['doña', 'nacida', 'soltera', '44.444.444-4', '20-NOVIEMBRE-2026']);
    expect(valoresAnexo({ ...base, fechaAnexo: '2026-11-13', fechaDesde: '2026-11-16' }).NOMBRE_FIRMA).toBe('MARÍA SOTO ROJAS');
  });
});
