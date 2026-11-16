import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import type { ContenidoOficio, DatosDocumento } from '../domain/oficio';

/** Marca en los metadatos del PDF: dice que la última página es el oficio de firma. */
const MARCA = 'nexus_oficio';

const CM = 72 / 2.54;
/** Mismos márgenes que el oficio de Word: 3 cm a cada lado y el sangrado de 0,63 cm del texto. */
const MARGEN = 3 * CM;
const SANGRIA = 357 / 20; // 357 twips en puntos
const TAM = 11;
const INTERLINEA = TAM * 1.15;

interface Linea { texto: string; justificar: boolean }

/** Parte `texto` en líneas que caben en `ancho`; todas menos la última se pueden justificar. */
function envolver(texto: string, fuente: PDFFont, ancho: number): Linea[] {
  const lineas: Linea[] = [];
  let actual = '';
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra;
    if (actual && fuente.widthOfTextAtSize(prueba, TAM) > ancho) {
      lineas.push({ texto: actual, justificar: true });
      actual = palabra;
    } else actual = prueba;
  }
  if (actual) lineas.push({ texto: actual, justificar: false });
  return lineas;
}

/** Texto plano de un PDF vía `pdftotext` (poppler), si está instalado; `null` si no. */
async function textoDePdf(pdf: Buffer): Promise<string | null> {
  const dir = await mkdtemp(join(tmpdir(), 'nexus-pdf-'));
  try {
    const ruta = join(dir, 'doc.pdf');
    await writeFile(ruta, pdf);
    return await new Promise<string | null>((res) => {
      execFile('pdftotext', ['-enc', 'UTF-8', '-layout', '-q', ruta, '-'], { timeout: 15_000, maxBuffer: 20 * 1024 * 1024 }, (err, out) => res(err ? null : out));
    });
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Lee del texto del PDF lo mismo que de un Word: código, revisión y nombre de la portada. */
export function datosDeTextoPdf(texto: string): DatosDocumento {
  const codigo = texto.match(/C[OÓ]DIGO\s+([A-Z]{2,3}-[A-Z]{3,4}-\d{3})/i)?.[1];
  // La versión viene partida en dos celdas de un dígito («0 1») o en una sola.
  const v = texto.match(/VERSI[OÓ]N\s+(\d)\s?(\d)\b/i) ?? texto.match(/VERSI[OÓ]N\s+(\d{1,2})\b/i);
  const revision = v ? (v[1] + (v[2] ?? '')).padStart(2, '0') : undefined;
  // El nombre va en la línea siguiente a la etiqueta «NOMBRE:» de la portada.
  const lineas = texto.split(/\r?\n/).map((l) => l.trim());
  const i = lineas.findIndex((l) => /^NOMBRE:?$/i.test(l));
  const nombre = i >= 0 ? lineas.slice(i + 1).find((l) => l !== '') : undefined;
  return { codigo, revision, nombre };
}

export class PdfSgi {
  private constructor(private readonly pdf: Buffer, private readonly doc: PDFDocument) {}

  static async abrir(contenido: Buffer): Promise<PdfSgi> {
    try {
      return new PdfSgi(contenido, await PDFDocument.load(contenido, { updateMetadata: false }));
    } catch {
      throw new Error('El archivo no es un PDF válido o está protegido');
    }
  }

  /** Datos de la portada, si `pdftotext` está disponible; si no, queda todo sin definir y se usa lo de la plataforma. */
  async datos(): Promise<DatosDocumento> {
    const t = await textoDePdf(this.pdf);
    return t ? datosDeTextoPdf(t) : {};
  }

  tieneOficio(): boolean {
    return (this.doc.getKeywords() ?? '').includes(MARCA);
  }

  /** Quita la hoja del oficio (la última), si el PDF la trae. */
  async sinOficio(): Promise<Buffer> {
    if (this.tieneOficio() && this.doc.getPageCount() > 1) {
      this.doc.removePage(this.doc.getPageCount() - 1);
      this.doc.setKeywords((this.doc.getKeywords() ?? '').split(/\s+/).filter((k) => k && !k.includes(MARCA)));
    }
    return Buffer.from(await this.doc.save());
  }

  /**
   * Agrega el oficio como última página, con el mismo texto y la misma
   * distribución que el de Word. Si el PDF ya traía uno, lo reemplaza. En
   * hojas tamaño carta (las que salen de los Word del SGI) copia además el
   * encabezado y el pie de la última página, para que se vea como parte del documento.
   */
  async conOficio(c: ContenidoOficio, firmaPng: Buffer, tamanoFirmaCm: { ancho: number; alto: number }): Promise<Buffer> {
    if (this.tieneOficio()) await this.quitarMarcaYPagina();
    const doc = this.doc;
    const ultima = doc.getPage(doc.getPageCount() - 1);
    const { width, height } = ultima.getSize();
    const carta = Math.abs(width - 612) < 2 && Math.abs(height - 792) < 2;

    // Se embeben antes de agregar la página nueva: la última sigue siendo la del documento.
    // Si la página no se deja copiar (PDF raro), el oficio sale igual, solo sin encabezado ni pie.
    const copiar = async (caja: { left: number; bottom: number; right: number; top: number }) => {
      // pdf-lib no copia páginas sin contenido (hojas en blanco): fallaría recién al guardar.
      try { return carta && ultima.node.Contents() ? await doc.embedPage(ultima, caja) : null; } catch { return null; }
    };
    const encabezado = await copiar({ left: 0, bottom: height - 80, right: width, top: height });
    const pie = await copiar({ left: 0, bottom: 0, right: width, top: 72 });

    const pagina = doc.addPage([width, height]);
    if (encabezado) pagina.drawPage(encabezado, { x: 0, y: height - 80 });
    if (pie) pagina.drawPage(pie, { x: 0, y: 0 });

    const normal = await doc.embedFont(StandardFonts.Helvetica);
    const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
    const firma = await doc.embedPng(firmaPng);

    const xTexto = MARGEN + SANGRIA;
    const anchoTexto = width - 2 * MARGEN - SANGRIA - 266 / 20;
    let y = height - 72 - 18; // bajo el encabezado (Word: título a ~1,2 cm bajo la tabla)

    const bajar = (puntos: number) => { y -= puntos; };
    const linea = (txt: string, x: number, f: PDFFont) => pagina.drawText(txt, { x, y, size: TAM, font: f, color: rgb(0, 0, 0) });
    const tw = (txt: string, f: PDFFont) => f.widthOfTextAtSize(txt, TAM);
    const centrado = (txt: string, f: PDFFont) => linea(txt, (width - tw(txt, f)) / 2, f);

    bajar(TAM); linea(c.titulo, xTexto, negrita); bajar(INTERLINEA + 12);
    linea(c.lugarFecha, xTexto + anchoTexto - tw(c.lugarFecha, normal), normal); bajar(INTERLINEA + 18);

    const rotulada = (rotulo: string, valor: string, despues: number) => {
      linea(rotulo, xTexto, negrita);
      const x = xTexto + tw(rotulo, negrita);
      const ancho = anchoTexto - tw(rotulo, negrita);
      envolver(valor, normal, ancho).forEach((l, i) => {
        if (i > 0) bajar(INTERLINEA);
        linea(l.texto, i === 0 ? x : xTexto, normal);
      });
      bajar(INTERLINEA + despues);
    };
    rotulada('DE: ', c.de, 3);
    rotulada('A: ', c.a, 3);
    rotulada('REF.: ', c.ref, 14);

    const parrafo = (txt: string, despues: number) => {
      for (const l of envolver(txt, normal, anchoTexto)) {
        if (l.justificar) {
          const palabras = l.texto.split(' ');
          const sobrante = anchoTexto - palabras.reduce((a, p) => a + tw(p, normal), 0);
          const hueco = sobrante / (palabras.length - 1 || 1);
          let x = xTexto;
          for (const p of palabras) { linea(p, x, normal); x += tw(p, normal) + hueco; }
        } else linea(l.texto, xTexto, normal);
        bajar(INTERLINEA);
      }
      bajar(despues);
    };
    c.parrafos.slice(0, 4).forEach((p) => parrafo(p, 8));
    parrafo(c.parrafos[4], 18);

    // Bloque de firma: «Aprobado por:» al margen, firma (con su raya) centrada, y los datos del firmante debajo.
    linea('Aprobado por:', MARGEN, normal); bajar(6);
    const fw = tamanoFirmaCm.ancho * CM, fh = tamanoFirmaCm.alto * CM;
    pagina.drawImage(firma, { x: (width - fw) / 2, y: y - fh, width: fw, height: fh });
    bajar(fh + 4);
    bajar(TAM); centrado(c.firmante.nombre, normal); bajar(INTERLINEA);
    centrado(`RUT: ${c.firmante.rut}`, normal); bajar(INTERLINEA);
    centrado(c.firmante.cargo, negrita); bajar(INTERLINEA);
    centrado(c.firmante.empresa, normal); bajar(INTERLINEA + 18);

    const pieDeOficio = (rotulo: string, valor: string) => {
      linea(rotulo, MARGEN, negrita);
      linea(valor, MARGEN + tw(rotulo, negrita), normal);
      bajar(INTERLINEA + 2);
    };
    pieDeOficio('Anexo: ', c.anexo);
    pieDeOficio('c.c.: ', c.cc);

    doc.setKeywords([...(doc.getKeywords() ?? '').split(/\s+/).filter(Boolean), MARCA]);
    return Buffer.from(await doc.save());
  }

  private async quitarMarcaYPagina() {
    if (this.doc.getPageCount() > 1) this.doc.removePage(this.doc.getPageCount() - 1);
    this.doc.setKeywords((this.doc.getKeywords() ?? '').split(/\s+/).filter((k) => k && !k.includes(MARCA)));
  }
}

