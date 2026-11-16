import AdmZip from 'adm-zip';
import type { ContenidoOficio, DatosDocumento } from '../domain/oficio';

/** Nombre de la hoja del oficio: es también la marca que dice que el libro ya está firmado. */
export const HOJA_OFICIO = 'Oficio de aprobación';

/**
 * Casilla de aprobación propia de un documento Excel, donde además de la hoja
 * del oficio se estampa la firma (y la fecha, si el formato la pide). Cada
 * matriz tiene su propio formato, así que se declara por código.
 */
export interface Estampa {
  hoja: string;
  /** Rango libre donde cabe la firma, p. ej. 'G20:H21'. */
  rango: string;
  /** Alto (pt) con que se dejan las filas del rango para que la firma entre. */
  filas?: Record<number, number>;
  /** Celda de «Fecha de aprobación», si el formato la tiene: se completa con la fecha de hoy. */
  fecha?: string;
}

export const ESTAMPAS: Record<string, Estampa[]> = {
  // «Aprobado por: GERENTE GENERAL | FIRMA» y su fecha, en la hoja de control.
  'MT-GOS-010': [{ hoja: 'Control de Datos', rango: 'G20:H21', filas: { 20: 30, 21: 30 }, fecha: 'D21' }],
  // El texto «APROBADO POR: NOMBRE DEL GERENTE…» ocupa el encabezado: la firma va a su derecha, fuera de la tabla.
  'MT-GOS-008': [
    { hoja: 'MATRIZ DE RIESGOS POR PROCESOS', rango: 'Y1:Z2', filas: { 1: 26, 2: 26 } },
    { hoja: 'MATRIZ DE OPORTUNIDADES', rango: 'Q1:R2', filas: { 1: 26, 2: 26 } },
  ],
};

const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT_SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const CT_DRAWING = 'application/vnd.openxmlformats-officedocument.drawing+xml';
const MARCA_PIC = 'nexus_firma';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nombreXml = (s: string) => esc(s);

// ── Medidas de hoja ─────────────────────────────────────────────────────

const EMU_PX = 9525;
const EMU_PT = 12700;

/** Ancho de columna en caracteres → EMU (fórmula de Excel con dígito de 7 px). */
const colEmu = (chars: number) => Math.trunc(((256 * chars + Math.trunc(128 / 7)) / 256) * 7) * EMU_PX;

function letraACol(l: string): number {
  return [...l].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0); // A=1
}

function parseRango(r: string) {
  const m = r.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/)!;
  return { c1: letraACol(m[1]), r1: Number(m[2]), c2: letraACol(m[3]), r2: Number(m[4]) };
}

function anchosColumnas(sheetXml: string): (col: number) => number {
  const pred = Number(sheetXml.match(/<sheetFormatPr[^>]*\bdefaultColWidth="([\d.]+)"/)?.[1] ?? 8.43);
  const cols: { min: number; max: number; w: number }[] = [...sheetXml.matchAll(/<col\b[^>]*>/g)].map((m) => ({
    min: Number(m[0].match(/\bmin="(\d+)"/)?.[1]), max: Number(m[0].match(/\bmax="(\d+)"/)?.[1]), w: Number(m[0].match(/\bwidth="([\d.]+)"/)?.[1] ?? pred),
  }));
  return (c) => colEmu(cols.find((x) => c >= x.min && c <= x.max)?.w ?? pred);
}

function altosFilas(sheetXml: string): (fila: number) => number {
  const pred = Number(sheetXml.match(/<sheetFormatPr[^>]*\bdefaultRowHeight="([\d.]+)"/)?.[1] ?? 15);
  return (f) => {
    const fila = sheetXml.match(new RegExp(`<row\\b[^>]*\\br="${f}"[^>]*>`))?.[0];
    return Math.round(Number(fila?.match(/\bht="([\d.]+)"/)?.[1] ?? pred) * EMU_PT);
  };
}

/** Fija el alto de una fila existente; si la fila no está en el XML no hace nada. */
function fijarAltoFila(sheetXml: string, fila: number, pt: number): string {
  return sheetXml.replace(new RegExp(`<row\\b([^>]*\\br="${fila}"[^>]*?)(/?)>`), (_m, attrs: string, cierre: string) =>
    `<row${attrs.replace(/\s(ht|customHeight)="[^"]*"/g, '')} ht="${pt}" customHeight="1"${cierre}>`);
}

/** Pone un texto (celda inline) en una celda ya existente, conservando su estilo. */
function fijarTexto(sheetXml: string, celda: string, texto: string): string {
  return sheetXml.replace(new RegExp(`<c\\b([^>]*\\br="${celda}"[^>]*?)(?:/>|>[\\s\\S]*?</c>)`), (_m, attrs: string) =>
    `<c${attrs.replace(/\st="[^"]*"/g, '')} t="inlineStr"><is><t>${esc(texto)}</t></is></c>`);
}

/** Convierte un desplazamiento (EMU) dentro de un rango en (índice 0-based, resto) recorriendo los tamaños. */
function ubicar(inicio: number, fin: number, delta: number, tam: (i: number) => number) {
  let i = inicio;
  let resto = delta;
  while (i < fin && resto >= tam(i)) { resto -= tam(i); i++; }
  return { i: i - 1, off: Math.max(0, Math.round(resto)) }; // i-1: de 1-based a 0-based
}

// ── Dibujo (imagen) ─────────────────────────────────────────────────────

function anclaImagen(id: number, rId: string, col: number, colOff: number, fila: number, filaOff: number, cx: number, cy: number) {
  return (
    `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${colOff}</xdr:colOff><xdr:row>${fila}</xdr:row><xdr:rowOff>${filaOff}</xdr:rowOff></xdr:from>` +
    `<xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_REL}"><xdr:nvPicPr><xdr:cNvPr id="${id}" name="${MARCA_PIC}_${id}" descr="Firma del Gerente General"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
    `<xdr:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
  );
}

const DRAWING_VACIO =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ' +
  `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${NS_REL}"></xdr:wsDr>`;

/** Un libro de Excel abierto para leerle lo necesario y agregarle el oficio de firma. */
export class XlsxSgi {
  private readonly zip: AdmZip;

  constructor(contenido: Buffer) {
    this.zip = new AdmZip(contenido);
    if (!this.zip.getEntry('xl/workbook.xml')) throw new Error('El archivo no es un libro de Excel (.xlsx) válido');
  }

  private txt(ruta: string): string { return this.zip.readAsText(ruta); }
  private poner(ruta: string, datos: string | Buffer) {
    const b = typeof datos === 'string' ? Buffer.from(datos, 'utf8') : datos;
    if (this.zip.getEntry(ruta)) this.zip.updateFile(ruta, b); else this.zip.addFile(ruta, b);
  }

  /** Hojas del libro: nombre y ruta del XML. */
  private hojas() {
    const rels = this.txt('xl/_rels/workbook.xml.rels');
    return [...this.txt('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map((m) => {
      const nombre = m[0].match(/\bname="([^"]*)"/)![1].replace(/&amp;/g, '&');
      const rid = m[0].match(/\br:id="([^"]*)"/)![1];
      const target = rels.match(new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*>`))![0].match(/\bTarget="([^"]*)"/)![1];
      return { nombre, rid, ruta: target.startsWith('/') ? target.slice(1) : `xl/${target}` };
    });
  }

  tieneOficio(): boolean { return this.hojas().some((h) => h.nombre === HOJA_OFICIO); }

  /** Número de revisión si el libro lo declara («Revisión: 01»); si no, queda sin definir. */
  datos(): DatosDocumento {
    const ss = this.zip.getEntry('xl/sharedStrings.xml') ? this.txt('xl/sharedStrings.xml') : '';
    const rev = ss.match(/Revisi(?:ó|&#243;|o)n:?\s*(?:<[^>]*>)*\s*(\d{1,2})\b/i)?.[1];
    return { revision: rev?.padStart(2, '0') };
  }

  /**
   * Agrega la hoja «Oficio de aprobación» (con la firma y su raya) y estampa la
   * firma sola en las casillas de aprobación que el formato del documento tenga.
   */
  conOficio(
    c: ContenidoOficio,
    firmaConRaya: { png: Buffer; ancho: number; alto: number },
    firmaSola: { png: Buffer; ancho: number; alto: number },
    estampas: Estampa[],
    fechaCorta: string,
  ): Buffer {
    if (this.tieneOficio()) this.quitarHojaOficio();
    this.agregarEstilos();
    this.agregarHojaOficio(c, firmaConRaya);
    for (const e of estampas) this.estampar(e, firmaSola, fechaCorta);
    return this.zip.toBuffer();
  }

  /** Quita solo la hoja del oficio (las estampas se deshacen restaurando la copia previa a la firma). */
  sinOficio(): Buffer {
    if (this.tieneOficio()) this.quitarHojaOficio();
    return this.zip.toBuffer();
  }

  // ── Hoja del oficio ───────────────────────────────────────────────────

  private estilos!: { normal: number; negrita: number; justificado: number; derecha: number; centro: number; centroNegrita: number };

  /** Agrega al final de styles.xml las fuentes y formatos que usa la hoja del oficio (Arial 11). */
  private agregarEstilos() {
    let s = this.txt('xl/styles.xml');
    const nFuentes = Number(s.match(/<fonts\b[^>]*\bcount="(\d+)"/)![1]);
    const nXfs = Number(s.match(/<cellXfs\b[^>]*\bcount="(\d+)"/)![1]);
    const fReg = nFuentes, fNeg = nFuentes + 1;
    s = s.replace(/<fonts\b([^>]*)\bcount="\d+"/, `<fonts$1count="${nFuentes + 2}"`)
      .replace('</fonts>', '<font><sz val="11"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="11"/><name val="Arial"/><family val="2"/></font></fonts>');
    const xf = (fuente: number, h: string) =>
      `<xf numFmtId="0" fontId="${fuente}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="${h}" vertical="top" wrapText="1"/></xf>`;
    s = s.replace(/<cellXfs\b([^>]*)\bcount="\d+"/, `<cellXfs$1count="${nXfs + 6}"`)
      .replace('</cellXfs>', xf(fReg, 'left') + xf(fNeg, 'left') + xf(fReg, 'justify') + xf(fReg, 'right') + xf(fReg, 'center') + xf(fNeg, 'center') + '</cellXfs>');
    this.poner('xl/styles.xml', s);
    this.estilos = { normal: nXfs, negrita: nXfs + 1, justificado: nXfs + 2, derecha: nXfs + 3, centro: nXfs + 4, centroNegrita: nXfs + 5 };
  }

  private agregarHojaOficio(c: ContenidoOficio, fc: { png: Buffer; ancho: number; alto: number }) {
    const e = this.estilos;
    const ANCHO_CHARS = 96;
    const CARS_LINEA = 92; // Arial 11 ≈ 6,3 px por carácter sobre 677 px de columna, con holgura
    const alto = (txt: string, min = 15) => Math.max(min, Math.ceil(txt.length / CARS_LINEA) * 15 + 3);

    const celdaTexto = (ref: string, estilo: number, texto: string) =>
      `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${esc(texto)}</t></is></c>`;
    const celdaRica = (ref: string, rotulo: string, valor: string) => {
      const rpr = (b: boolean) => `<rPr>${b ? '<b/>' : ''}<sz val="11"/><rFont val="Arial"/><family val="2"/></rPr>`;
      return `<c r="${ref}" s="${e.normal}" t="inlineStr"><is><r>${rpr(true)}<t xml:space="preserve">${esc(rotulo)}</t></r><r>${rpr(false)}<t xml:space="preserve">${esc(valor)}</t></r></is></c>`;
    };

    const filas: string[] = [];
    let n = 1;
    const fila = (ht: number, celda?: string) => { n++; filas.push(`<row r="${n}" ht="${ht}" customHeight="1">${celda ?? ''}</row>`); return n; };
    const hueco = (ht: number) => { n++; filas.push(`<row r="${n}" ht="${ht}" customHeight="1"/>`); };

    fila(22, celdaTexto(`B${n + 1}`, e.negrita, c.titulo));
    fila(26, celdaTexto(`B${n + 1}`, e.derecha, c.lugarFecha));
    fila(alto(c.de), celdaRica(`B${n + 1}`, 'DE: ', c.de));
    fila(alto(c.a), celdaRica(`B${n + 1}`, 'A: ', c.a));
    fila(alto(c.ref) + 8, celdaRica(`B${n + 1}`, 'REF.: ', c.ref));
    c.parrafos.forEach((p, i) => fila(alto(p) + (i === c.parrafos.length - 1 ? 14 : 8), celdaTexto(`B${n + 1}`, e.justificado, p)));
    fila(18, celdaTexto(`B${n + 1}`, e.normal, 'Aprobado por:'));

    // La firma (con su raya) flota sobre esta fila, centrada.
    const altoFirmaCm = 3.5;
    const cy = Math.round(altoFirmaCm * 360000);
    const cx = Math.round((cy * fc.ancho) / fc.alto);
    const filaFirma = n + 1;
    hueco(Math.ceil(altoFirmaCm * 28.35) + 4);

    fila(16, celdaTexto(`B${n + 1}`, e.centro, c.firmante.nombre));
    fila(16, celdaTexto(`B${n + 1}`, e.centro, `RUT: ${c.firmante.rut}`));
    fila(16, celdaTexto(`B${n + 1}`, e.centroNegrita, c.firmante.cargo));
    fila(16, celdaTexto(`B${n + 1}`, e.centro, c.firmante.empresa));
    hueco(18);
    fila(alto(c.anexo) , celdaRica(`B${n + 1}`, 'Anexo: ', c.anexo));
    fila(alto(c.cc), celdaRica(`B${n + 1}`, 'c.c.: ', c.cc));

    const hoja =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_REL}">` +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      `<dimension ref="B2:B${n}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>` +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      `<cols><col min="1" max="1" width="3" customWidth="1"/><col min="2" max="2" width="${ANCHO_CHARS}" customWidth="1"/></cols>` +
      `<sheetData>${filas.join('')}</sheetData>` +
      '<pageMargins left="0.8" right="0.8" top="0.8" bottom="0.8" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="1" orientation="portrait" fitToWidth="1" fitToHeight="1"/>' +
      '<drawing r:id="rId1"/></worksheet>';

    const nSheet = this.siguiente('xl/worksheets/', /^sheet(\d+)\.xml$/);
    const nDraw = this.siguiente('xl/drawings/', /^drawing(\d+)\.xml$/);
    const nImg = this.siguiente('xl/media/', /^nexus-firma-(\d+)\.png$/);
    const rutaHoja = `xl/worksheets/sheet${nSheet}.xml`;
    this.poner(rutaHoja, hoja);
    this.poner(`xl/worksheets/_rels/sheet${nSheet}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/drawing" Target="../drawings/drawing${nDraw}.xml"/></Relationships>`);

    const colOff = Math.max(0, Math.round((colEmu(ANCHO_CHARS) - cx) / 2));
    this.poner(`xl/drawings/drawing${nDraw}.xml`, DRAWING_VACIO.replace('</xdr:wsDr>', `${anclaImagen(2, 'rId1', 1, colOff, filaFirma - 1, 0, cx, cy)}</xdr:wsDr>`));
    this.poner(`xl/drawings/_rels/drawing${nDraw}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/image" Target="../media/nexus-firma-${nImg}.png"/></Relationships>`);
    this.poner(`xl/media/nexus-firma-${nImg}.png`, fc.png);

    this.registrarTipos([[`/${rutaHoja}`, CT_SHEET], [`/xl/drawings/drawing${nDraw}.xml`, CT_DRAWING]]);

    // Alta en el libro: relación + entrada en <sheets> (al final, para no mover los índices de las demás).
    const rid = 'rIdNexusOficio';
    this.poner('xl/_rels/workbook.xml.rels', this.txt('xl/_rels/workbook.xml.rels').replace('</Relationships>',
      `<Relationship Id="${rid}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${nSheet}.xml"/></Relationships>`));
    // `xmlns:r` va en el propio <sheet>: hay libros (los que escribe openpyxl) que lo declaran en cada <sheet> y no en la raíz,
    // y sin esto el prefijo queda sin declarar y Excel dice que el archivo está dañado.
    const wb = this.txt('xl/workbook.xml');
    const maxId = Math.max(...[...wb.matchAll(/<sheet\b[^>]*\bsheetId="(\d+)"/g)].map((m) => Number(m[1])));
    this.poner('xl/workbook.xml', wb.replace('</sheets>', `<sheet xmlns:r="${NS_REL}" name="${nombreXml(HOJA_OFICIO)}" sheetId="${maxId + 1}" r:id="${rid}"/></sheets>`));
  }

  private quitarHojaOficio() {
    const h = this.hojas().find((x) => x.nombre === HOJA_OFICIO)!;
    const rel = `xl/worksheets/_rels/${h.ruta.split('/').pop()}.rels`;
    const dibujo = this.zip.getEntry(rel) ? this.txt(rel).match(/Target="\.\.\/drawings\/([^"]+)"/)?.[1] : undefined;
    this.poner('xl/workbook.xml', this.txt('xl/workbook.xml').replace(new RegExp(`<sheet\\b[^>]*\\br:id="${h.rid}"[^>]*/>`), ''));
    this.poner('xl/_rels/workbook.xml.rels', this.txt('xl/_rels/workbook.xml.rels').replace(new RegExp(`<Relationship\\b[^>]*\\bId="${h.rid}"[^>]*/>`), ''));
    const borrar = [h.ruta, rel];
    if (dibujo) {
      borrar.push(`xl/drawings/${dibujo}`, `xl/drawings/_rels/${dibujo}.rels`);
      const img = this.zip.getEntry(`xl/drawings/_rels/${dibujo}.rels`) && this.txt(`xl/drawings/_rels/${dibujo}.rels`).match(/Target="\.\.\/media\/([^"]+)"/)?.[1];
      if (img) borrar.push(`xl/media/${img}`);
    }
    let tipos = this.txt('[Content_Types].xml');
    for (const r of borrar) {
      if (this.zip.getEntry(r)) this.zip.deleteFile(r);
      tipos = tipos.replace(new RegExp(`<Override\\b[^>]*PartName="/${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`), '');
    }
    this.poner('[Content_Types].xml', tipos);
  }

  // ── Estampa en la casilla de aprobación del documento ─────────────────

  private estampar(e: Estampa, f: { png: Buffer; ancho: number; alto: number }, fechaCorta: string) {
    const h = this.hojas().find((x) => x.nombre === e.hoja);
    if (!h) return; // el formato ya no trae esa hoja: se sigue sin estampar
    let xml = this.txt(h.ruta);
    for (const [fila, pt] of Object.entries(e.filas ?? {})) xml = fijarAltoFila(xml, Number(fila), pt);
    if (e.fecha) xml = fijarTexto(xml, e.fecha, fechaCorta);

    // Medidas del rango y de la imagen: cabe entera, sin deformarse, centrada.
    const { c1, r1, c2, r2 } = parseRango(e.rango);
    const anchoCol = anchosColumnas(xml), altoFila = altosFilas(xml);
    let W = 0, H = 0;
    for (let c = c1; c <= c2; c++) W += anchoCol(c);
    for (let r = r1; r <= r2; r++) H += altoFila(r);
    const margen = 0.06 * 360000;
    const k = Math.min((W - 2 * margen) / f.ancho, (H - 2 * margen) / f.alto);
    const cx = Math.round(f.ancho * k), cy = Math.round(f.alto * k);
    const col = ubicar(c1, c2 + 1, (W - cx) / 2, anchoCol);
    const fil = ubicar(r1, r2 + 1, (H - cy) / 2, altoFila);

    // Dibujo de la hoja: se reutiliza el que tenga (logos, etc.) o se crea uno.
    const relHoja = `xl/worksheets/_rels/${h.ruta.split('/').pop()}.rels`;
    let relsHoja = this.zip.getEntry(relHoja) ? this.txt(relHoja) : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    let rutaDibujo: string;
    const existente = xml.match(/<drawing\b[^>]*\br:id="([^"]+)"/)?.[1];
    if (existente) {
      rutaDibujo = `xl/drawings/${relsHoja.match(new RegExp(`<Relationship\\b[^>]*\\bId="${existente}"[^>]*>`))![0].match(/Target="\.\.\/drawings\/([^"]+)"/)![1]}`;
    } else {
      const n = this.siguiente('xl/drawings/', /^drawing(\d+)\.xml$/);
      rutaDibujo = `xl/drawings/drawing${n}.xml`;
      this.poner(rutaDibujo, DRAWING_VACIO);
      relsHoja = relsHoja.replace('</Relationships>', `<Relationship Id="rIdNexusDib" Type="${NS_REL}/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`);
      this.poner(relHoja, relsHoja);
      // <drawing> va antes de legacyDrawing/tableParts/extLst, si los hay.
      const antes = xml.search(/<(legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b/);
      const tag = '<drawing r:id="rIdNexusDib"/>';
      xml = antes >= 0 ? xml.slice(0, antes) + tag + xml.slice(antes) : xml.replace('</worksheet>', `${tag}</worksheet>`);
      if (!/<worksheet\b[^>]*xmlns:r=/.test(xml)) xml = xml.replace('<worksheet ', `<worksheet xmlns:r="${NS_REL}" `);
      this.registrarTipos([[`/${rutaDibujo}`, CT_DRAWING]]);
    }
    this.poner(h.ruta, xml);

    const nImg = this.siguiente('xl/media/', /^nexus-firma-(\d+)\.png$/);
    this.poner(`xl/media/nexus-firma-${nImg}.png`, f.png);
    const relDibujo = `xl/drawings/_rels/${rutaDibujo.split('/').pop()}.rels`;
    let relsD = this.zip.getEntry(relDibujo) ? this.txt(relDibujo) : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    const rId = `rIdNexusImg${nImg}`;
    relsD = relsD.replace('</Relationships>', `<Relationship Id="${rId}" Type="${NS_REL}/image" Target="../media/nexus-firma-${nImg}.png"/></Relationships>`);
    this.poner(relDibujo, relsD);

    let dib = this.txt(rutaDibujo);
    if (!dib.includes('</xdr:wsDr>')) return; // dibujo con otro prefijo de espacio de nombres: no se toca
    const idPic = 9000 + nImg;
    dib = dib.replace('</xdr:wsDr>', `${anclaImagen(idPic, rId, col.i, col.off, fil.i, fil.off, cx, cy)}</xdr:wsDr>`);
    this.poner(rutaDibujo, dib);
    this.registrarTipos([]); // asegura el tipo png
  }

  // ── Utilidades del paquete ────────────────────────────────────────────

  /** Siguiente número libre entre los archivos de `dir` que cumplen `patron`. */
  private siguiente(dir: string, patron: RegExp): number {
    const usados = this.zip.getEntries()
      .filter((x) => x.entryName.startsWith(dir) && !x.entryName.slice(dir.length).includes('/'))
      .map((x) => Number(x.entryName.slice(dir.length).match(patron)?.[1] ?? 0));
    return Math.max(0, ...usados) + 1;
  }

  private registrarTipos(overrides: [string, string][]) {
    let t = this.txt('[Content_Types].xml');
    if (!/Extension="png"/i.test(t)) t = t.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
    for (const [parte, tipo] of overrides) {
      if (!t.includes(`PartName="${parte}"`)) t = t.replace('</Types>', `<Override PartName="${parte}" ContentType="${tipo}"/></Types>`);
    }
    this.poner('[Content_Types].xml', t);
  }
}
