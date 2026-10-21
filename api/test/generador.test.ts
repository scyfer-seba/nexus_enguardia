/**
 * Pruebas del dominio del Generador: la sustitución de variables sobre el XML
 * de un .docx (incluidos los marcadores partidos entre runs) y las reglas de
 * resolución. Puras, sin abrir un documento real.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import {
  sustituirVariables,
  variablesRequeridas,
  variablesSinResolver,
} from '../src/modules/generador/domain/plantilla-docx';
import { resolverVariables, evaluarGeneracion } from '../src/modules/generador/domain/generacion';

const parrafo = (interior: string) => `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr>${interior}</w:p>`;
const run = (texto: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${texto}</w:t></w:r>`;
const textoDe = (xml: string) =>
  [...xml.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');

describe('sustituirVariables — marcador en un solo run', () => {
  it('reemplaza {{VAR}} por su valor', () => {
    const xml = parrafo(run('Estimado {{NOMBRE}}, bienvenido.'));
    const out = sustituirVariables(xml, { NOMBRE: 'Ana Pérez' });
    expect(textoDe(out)).toBe('Estimado Ana Pérez, bienvenido.');
    expect(out).not.toContain('{{');
  });
});

describe('sustituirVariables — marcador partido entre varios runs', () => {
  it('lo reconstruye aunque Word lo haya cortado en tres runs', () => {
    const xml = parrafo(run('{{') + run('SUELDO_BASE') + run('}}'));
    const out = sustituirVariables(xml, { SUELDO_BASE: '620000' });
    expect(textoDe(out)).toBe('620000');
    expect(out).not.toContain('{{');
  });

  it('marcador partido con texto alrededor', () => {
    const xml = parrafo(run('El sueldo es $ {{SUEL') + run('DO}} pesos.'));
    const out = sustituirVariables(xml, { SUELDO: '620.000' });
    expect(textoDe(out)).toBe('El sueldo es $ 620.000 pesos.');
  });

  it('dos marcadores en el mismo párrafo', () => {
    const xml = parrafo(run('{{A}}') + run(' y ') + run('{{B}}'));
    const out = sustituirVariables(xml, { A: 'uno', B: 'dos' });
    expect(textoDe(out)).toBe('uno y dos');
  });
});

describe('sustituirVariables — no destruye el formato del resto', () => {
  it('preserva un run en negrita que no toca ningún marcador', () => {
    const xml = parrafo(run('IMPORTANTE ', '<w:rPr><w:b/></w:rPr>') + run('para {{NOMBRE}}.'));
    const out = sustituirVariables(xml, { NOMBRE: 'Ana' });
    expect(out).toContain('<w:rPr><w:b/></w:rPr>');
    expect(textoDe(out)).toBe('IMPORTANTE para Ana.');
  });

  it('no toca un párrafo sin marcadores', () => {
    const xml = parrafo(run('Cláusula ', '<w:rPr><w:i/></w:rPr>') + run('primera.'));
    expect(sustituirVariables(xml, { NOMBRE: 'Ana' })).toBe(xml);
  });
});

describe('variablesRequeridas / variablesSinResolver', () => {
  it('lista las variables únicas del documento', () => {
    const xml = parrafo(run('{{A}} {{B}} {{A}}'));
    expect(variablesRequeridas(xml)).toEqual(['A', 'B']);
  });

  it('un marcador sin valor se queda y se reporta', () => {
    const xml = parrafo(run('{{SUELDO_BASE}} y {{BONO}}'));
    const out = sustituirVariables(xml, { SUELDO_BASE: '620000' });
    expect(out).toContain('{{BONO}}');
    expect(variablesSinResolver(xml, { SUELDO_BASE: '620000' })).toEqual(['BONO']);
  });
});

describe('resolverVariables', () => {
  const declaradas = [
    { clave: 'RUT', origen: 'sistema' as const, fuente: 'employee.rut', obligatoria: true },
    { clave: 'BONO', origen: 'manual' as const, obligatoria: true },
    { clave: 'NOTA', origen: 'manual' as const, obligatoria: false },
  ];

  it('no pide al usuario lo que ya está en el sistema', () => {
    const r = resolverVariables(declaradas, { employee: { rut: '12345678-5' } }, { BONO: '50000' });
    expect(r.valores).toEqual({ RUT: '12345678-5', BONO: '50000' });
    expect(r.faltantesObligatorias).toEqual([]);
  });

  it('marca faltante la variable obligatoria manual que no vino', () => {
    const r = resolverVariables(declaradas, { employee: { rut: '12345678-5' } }, {});
    expect(r.faltantesObligatorias).toEqual(['BONO']);
  });

  it('propaga requiereRevisionHumana', () => {
    const conClausula = [{ clave: 'X', origen: 'manual' as const, requiereRevisionHumana: true }];
    expect(resolverVariables(conClausula, {}, { X: 'v' }).requiereRevisionHumana).toBe(true);
  });
});

describe('evaluarGeneracion', () => {
  const base = { valores: {}, detalle: [], faltantesObligatorias: [] as string[], requiereRevisionHumana: false };

  it('rechaza si faltan obligatorias y no se pidió borrador', () => {
    expect(() => evaluarGeneracion({ ...base, faltantesObligatorias: ['BONO'] }, false)).toThrow(/obligatorias/i);
  });

  it('permite borrador con permitirSinResolver, pero no se podrá emitir', () => {
    const r = evaluarGeneracion({ ...base, faltantesObligatorias: ['BONO'] }, true);
    expect(r.estado).toBe('BORRADOR');
    expect(r.puedeEmitirse).toBe(false);
  });

  it('una cláusula que requiere revisión humana bloquea la emisión', () => {
    const r = evaluarGeneracion({ ...base, requiereRevisionHumana: true }, false);
    expect(r.puedeEmitirse).toBe(false);
  });

  it('sin faltantes ni revisión humana ⇒ emitible', () => {
    expect(evaluarGeneracion(base, false).puedeEmitirse).toBe(true);
  });
});
