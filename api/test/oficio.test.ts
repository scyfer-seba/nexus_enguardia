/**
 * Pruebas del oficio de aprobación: lectura de la portada, textos y XML.
 * Correr con: npm test
 */
import AdmZip from 'adm-zip';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { DocxSgi } from '../src/modules/sistema-gestion/infrastructure/firma-docx';
import { PdfSgi, datosDeTextoPdf } from '../src/modules/sistema-gestion/infrastructure/firma-pdf';
import { ESTAMPAS, HOJA_OFICIO, XlsxSgi } from '../src/modules/sistema-gestion/infrastructure/firma-xlsx';
import {
  acentuar, construirOficio, contenidoOficio, fechaLarga, leerDatosDocumento, numeroOficio, parrafosDe, quitarOficio, tituloLegible,
} from '../src/modules/sistema-gestion/domain/oficio';

const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;

describe('leerDatosDocumento', () => {
  it('toma NOMBRE de la portada y CÓDIGO / VERSIÓN del encabezado', () => {
    const cuerpo = p('TIPO DE DOCUMENTO:') + p('NOMBRE:') + p('PROCEDIMIENTO CONTROL DE INFORMACION DOCUMENTADA');
    const enc = p('FECHA:') + p('OCT-2026') + p('VERSIÓN') + p('0') + p('1') + p('CODIGO') + p('PR-GOS-001');
    expect(leerDatosDocumento(cuerpo, enc)).toEqual({
      codigo: 'PR-GOS-001', nombre: 'PROCEDIMIENTO CONTROL DE INFORMACION DOCUMENTADA', revision: '01',
    });
  });

  it('sin cuadro NOMBRE usa el título del encabezado (lo que va antes de FECHA)', () => {
    const enc = p('POLITICA DE OPERACIONES') + p('FECHA:') + p('SEPT-2026') + p('CODIGO') + p('PO-GOS-006');
    expect(leerDatosDocumento(p('sin cuadro'), enc).nombre).toBe('POLITICA DE OPERACIONES');
  });

  it('versión en una sola celda y sin etiquetas: lo que falta queda sin definir', () => {
    expect(leerDatosDocumento(p('x'), p('VERSIÓN') + p('12')).revision).toBe('12');
    expect(leerDatosDocumento(p('x'), p('nada'))).toEqual({ codigo: undefined, nombre: undefined, revision: undefined });
  });

  it('une los fragmentos de un párrafo y decodifica entidades', () => {
    expect(parrafosDe('<w:p><w:r><w:t>A &amp;</w:t></w:r><w:r><w:t xml:space="preserve"> B</w:t></w:r></w:p>')).toEqual(['A & B', '']);
  });
});

describe('textos', () => {
  it('restaura tildes de -CIÓN/-SIÓN y de unas pocas palabras', () => {
    expect(acentuar('PROCEDIMIENTO CONTROL DE INFORMACION DOCUMENTADA')).toBe('PROCEDIMIENTO CONTROL DE INFORMACIÓN DOCUMENTADA');
    expect(acentuar('POLITICA DE GESTION')).toBe('POLÍTICA DE GESTIÓN');
    expect(acentuar('OPERACIONES')).toBe('OPERACIONES'); // el plural no lleva tilde
  });

  it('título legible: minúsculas, partículas en minúscula y siglas intactas', () => {
    expect(tituloLegible('PROCEDIMIENTO CONTROL DE INFORMACIÓN DOCUMENTADA')).toBe('Procedimiento Control de Información Documentada');
    expect(tituloLegible('MATRIZ DE RIESGOS DEL SGOSP')).toBe('Matriz de Riesgos del SGOSP');
  });

  it('fecha larga en español y número de oficio con tres dígitos', () => {
    expect(fechaLarga(new Date('2026-10-30T15:00:00Z'))).toBe('30 de octubre de 2026');
    expect(numeroOficio(7, 2026)).toBe('GOS-007/2026');
  });
});

describe('construirOficio', () => {
  const base = {
    numero: 1, fecha: new Date('2026-10-30T15:00:00Z'), tipo: 'procedimiento', codigo: 'PR-GOS-001',
    nombre: 'PROCEDIMIENTO CONTROL DE INFORMACION DOCUMENTADA', revision: '01',
    firmante: { nombre: 'Juan Pablo Rojas Díaz', rut: '55.555.555-5', cargo: 'Gerente General', empresa: 'ENGUARDIA' },
    imagen: { cx: 1000, cy: 500 },
  };
  const texto = (xml: string) => parrafosDe(xml).join('\n');

  it('lleva número, fecha de hoy, referencia, firmante y UNA sola firma', () => {
    const t = texto(construirOficio(base));
    expect(t).toContain('OFICIO N° GOS-001/2026');
    expect(t).toContain('Santiago, 30 de octubre de 2026');
    expect(t).toContain('Aprobación del PR-GOS-001 – Procedimiento Control de Información Documentada, Revisión 01');
    expect(t).toContain('Juan Pablo Rojas Díaz');
    expect(t).toContain('RUT: 55.555.555-5');
    expect(t).not.toContain('Firma:');
    expect(t).not.toContain('Fecha:');
    expect(construirOficio(base).match(/<w:drawing>/g)).toHaveLength(1);
  });

  it('el tipo cambia el texto y concuerda en género', () => {
    const pol = texto(construirOficio({ ...base, tipo: 'politica', codigo: 'PO-GOS-006', nombre: 'POLITICA DE OPERACIONES' }));
    expect(pol).toContain('aprobación formal de la política PO-GOS-006');
    expect(pol).toContain('establecido en esta política');
    expect(pol).toContain('cumplimiento de la presente política');
    const man = texto(construirOficio({ ...base, tipo: 'manual', codigo: 'MA-GOS-002' }));
    expect(man).toContain('aprobación formal del manual MA-GOS-002');
    expect(man).toContain('establecido en este manual');
  });

  it('quitarOficio deja el documento como estaba, y no falla si no hay oficio', () => {
    const doc = '<w:body><w:p><w:r><w:t>contenido</w:t></w:r></w:p>';
    const con = doc + construirOficio(base) + '<w:sectPr/></w:body>';
    expect(quitarOficio(con)).toBe(doc + '<w:sectPr/></w:body>');
    expect(quitarOficio(doc)).toBe(doc);
  });
});

describe('DocxSgi: firmar y quitar la firma', () => {
  // Un .docx mínimo: lo justo para que el oficio entre y salga.
  const minimo = () => {
    const z = new AdmZip();
    z.addFile('[Content_Types].xml', Buffer.from('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'));
    z.addFile('word/_rels/document.xml.rels', Buffer.from('<Relationships></Relationships>'));
    z.addFile('word/document.xml', Buffer.from('<w:document><w:body><w:p><w:r><w:t>contenido</w:t></w:r></w:p><w:sectPr/></w:body></w:document>'));
    return z.toBuffer();
  };
  const params = {
    numero: 1, fecha: new Date('2026-10-30T15:00:00Z'), tipo: 'procedimiento', codigo: 'PR-GOS-001', nombre: 'X', revision: '01',
    firmante: { nombre: 'a', rut: 'b', cargo: 'c', empresa: 'd' }, imagen: { cx: 1, cy: 1 },
  };
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');

  it('el oficio entra antes del cierre del cuerpo y quitarlo deja el documento como estaba', () => {
    const firmado = new DocxSgi(minimo()).conOficio(construirOficio(params), png);
    const d = new DocxSgi(firmado);
    expect(d.tieneOficio()).toBe(true);
    const zf = new AdmZip(firmado);
    expect(zf.getEntry('word/media/nexus-firma.png')).toBeTruthy();
    expect(zf.readAsText('word/document.xml').indexOf('nexus_oficio')).toBeLessThan(zf.readAsText('word/document.xml').indexOf('<w:sectPr'));

    const limpio = new AdmZip(d.sinOficio());
    expect(limpio.readAsText('word/document.xml')).toBe('<w:document><w:body><w:p><w:r><w:t>contenido</w:t></w:r></w:p><w:sectPr/></w:body></w:document>');
    expect(limpio.getEntry('word/media/nexus-firma.png')).toBeNull();
    expect(limpio.readAsText('word/_rels/document.xml.rels')).not.toContain('rIdNexusFirma');
  });
});

describe('PDF y Excel: el oficio entra y sale', () => {
  const params = {
    numero: 1, fecha: new Date('2026-10-30T15:00:00Z'), tipo: 'matriz', codigo: 'MT-GOS-010', nombre: 'DESCRIPTOR DE CARGO', revision: '01',
    firmante: { nombre: 'a', rut: 'b', cargo: 'Gerente General', empresa: 'd' }, imagen: { cx: 1, cy: 1 },
  };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const firma = { png, ancho: 1, alto: 1 };

  it('PDF: agrega una página con el texto, la refirma sin duplicar y se puede quitar', async () => {
    const base = await PDFDocument.create();
    base.addPage([612, 792]); base.addPage([612, 792]);
    const original = Buffer.from(await base.save());

    const firmado = await (await PdfSgi.abrir(original)).conOficio(contenidoOficio(params), png, { ancho: 3, alto: 3 });
    expect((await PDFDocument.load(firmado)).getPageCount()).toBe(3);
    expect(await PdfSgi.abrir(firmado).then((p) => p.tieneOficio())).toBe(true);

    const refirmado = await (await PdfSgi.abrir(firmado)).conOficio(contenidoOficio({ ...params, numero: 2 }), png, { ancho: 3, alto: 3 });
    expect((await PDFDocument.load(refirmado)).getPageCount()).toBe(3);

    const limpio = await (await PdfSgi.abrir(firmado)).sinOficio();
    expect((await PDFDocument.load(limpio)).getPageCount()).toBe(2);
    expect(await PdfSgi.abrir(limpio).then((p) => p.tieneOficio())).toBe(false);
  });

  it('PDF: lee código, versión y nombre del texto de la portada', () => {
    expect(datosDeTextoPdf('NOMBRE:\nPROCEDIMIENTO X\nVERSIÓN 0 1\nCODIGO PR-GOS-001')).toEqual({
      codigo: 'PR-GOS-001', revision: '01', nombre: 'PROCEDIMIENTO X',
    });
  });

  it('Excel: agrega la hoja del oficio, estampa la firma y la fecha, y la hoja se puede quitar', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Control de Datos');
    ws.getCell('D21').value = 2026;
    ws.mergeCells('G20:H21');
    wb.addWorksheet('Otra');
    const original = Buffer.from(await wb.xlsx.writeBuffer());

    const x = new XlsxSgi(original);
    expect(x.tieneOficio()).toBe(false);
    const firmado = x.conOficio(contenidoOficio(params), firma, firma, ESTAMPAS['MT-GOS-010'], '30-10-2026');

    const abierto = new ExcelJS.Workbook();
    await abierto.xlsx.load(firmado);
    expect(abierto.worksheets.map((h) => h.name)).toEqual(['Control de Datos', 'Otra', HOJA_OFICIO]);
    expect(String(abierto.getWorksheet('Control de Datos')!.getCell('D21').value)).toBe('30-10-2026');
    // dos imágenes: la del oficio (firma con raya) y la estampada en la casilla de aprobación
    expect(new AdmZip(firmado).getEntries().filter((e) => /^xl\/media\/nexus-firma-\d+\.png$/.test(e.entryName))).toHaveLength(2);
    expect(abierto.getWorksheet(HOJA_OFICIO)!.getCell('B2').value).toBe('OFICIO N° GOS-001/2026');

    const sinHoja = new XlsxSgi(firmado);
    expect(sinHoja.tieneOficio()).toBe(true);
    const limpio = new ExcelJS.Workbook();
    await limpio.xlsx.load(sinHoja.sinOficio());
    expect(limpio.worksheets.map((h) => h.name)).toEqual(['Control de Datos', 'Otra']);
  });
});
