import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';

/**
 * «Informe de pendientes» en PDF con la identidad de la empresa (logo + rojo/tinta de marca, los mismos tonos que
 * la ficha del trabajador). Por trabajador: lo que le FALTA o está VENCIDO / POR VENCER. Solo lectura de datos.
 */
export interface Pendiente { documento: string; situacion: 'Falta' | 'Vencido' | 'Por vencer' | 'Mensual pendiente' | 'Cierre de desvinculación'; detalle: string }
export interface TrabajadorPendiente { rut: string; nombre: string; instalacion: string | null; estado: string; items: Pendiente[]; grupo?: string }
export interface DatosInforme {
  empresa: { nombre: string; rut: string; logo?: { datos: Buffer; mime: string } };
  generadoPor: string;
  /** Área del informe: «Recursos Humanos» / «Prevención de Riesgos». Sin ella, todo. */
  area?: string;
  trabajadores: TrabajadorPendiente[];
}

const A4 = { w: 595.28, h: 841.89 }, M = 40;
const ROJO = rgb(0.78, 0.09, 0.13), TINTA = rgb(0.11, 0.12, 0.15), GRIS = rgb(0.42, 0.44, 0.48), LINEA = rgb(0.86, 0.87, 0.89);
const AMBAR = rgb(0.7, 0.45, 0.05), FONDO = rgb(0.97, 0.95, 0.95);
const COLOR: Record<Pendiente['situacion'], ReturnType<typeof rgb>> = {
  Falta: ROJO, Vencido: ROJO, 'Por vencer': AMBAR, 'Mensual pendiente': TINTA, 'Cierre de desvinculación': GRIS,
};
const limpiar = (s: string) => s.normalize('NFC').replace(/[^\x20-\x7E\xA0-\xFF—–‘’“”•…·]/g, '?');
const rutFmt = (r: string) => { const [n, dv] = r.split('-'); return n ? `${n.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}` : r; };

export async function construirInformePdf(d: DatosInforme): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = d.empresa.logo ? await (d.empresa.logo.mime === 'image/jpeg' ? pdf.embedJpg(d.empresa.logo.datos) : pdf.embedPng(d.empresa.logo.datos)) : null;
  let page!: PDFPage, y = 0;
  const T = (s: string, x: number, yy: number, size: number, font: PDFFont = f, color = TINTA) => page.drawText(limpiar(s), { x, y: yy, size, font, color });
  const corta = (s: string, font: PDFFont, size: number, ancho: number) => {
    s = limpiar(s);
    while (s.length > 1 && font.widthOfTextAtSize(s, size) > ancho) s = s.slice(0, -2) + '…';
    return s;
  };
  const nueva = () => {
    page = pdf.addPage([A4.w, A4.h]);
    if (logo) {
      let h = 34, w = (logo.width / logo.height) * h;
      if (w > 160) { h = (h * 160) / w; w = 160; }
      page.drawImage(logo, { x: M, y: A4.h - M - 40 + (40 - h) / 2, width: w, height: h });
    } else T(d.empresa.nombre, M, A4.h - M - 20, 16, fb);
    const t1 = d.area ? `Documentación pendiente · ${d.area}` : 'Informe de documentación pendiente';
    T(t1, A4.w - M - fb.widthOfTextAtSize(limpiar(t1), 11), A4.h - M - 14, 11, fb);
    const t2 = `${d.empresa.nombre} · RUT ${rutFmt(d.empresa.rut)}`;
    T(t2, A4.w - M - f.widthOfTextAtSize(limpiar(t2), 8.5), A4.h - M - 27, 8.5, f, GRIS);
    page.drawLine({ start: { x: M, y: A4.h - M - 46 }, end: { x: A4.w - M, y: A4.h - M - 46 }, thickness: 2, color: ROJO });
    y = A4.h - M - 66;
  };
  const espacio = (h: number) => { if (y - h < M + 24) nueva(); };

  nueva();
  // Resumen
  const todos = d.trabajadores.flatMap((t) => t.items);
  const cuenta = (s: Pendiente['situacion']) => todos.filter((i) => i.situacion === s).length;
  const hoy = new Date().toLocaleDateString('es-CL', { timeZone: 'America/Santiago' });
  T(`Generado el ${hoy} por ${d.generadoPor}`, M, y, 9, f, GRIS); y -= 22;
  const kpis: [string, number, ReturnType<typeof rgb>][] = [
    ['Trabajadores', d.trabajadores.length, TINTA], ['Faltan', cuenta('Falta'), ROJO], ['Vencidos', cuenta('Vencido'), ROJO],
    ['Por vencer (30 días)', cuenta('Por vencer'), AMBAR], ['Mensuales pendientes', cuenta('Mensual pendiente'), TINTA],
  ];
  const ancho = (A4.w - 2 * M - 4 * 8) / 5;
  kpis.forEach(([l, n, c], i) => {
    const x = M + i * (ancho + 8);
    page.drawRectangle({ x, y: y - 44, width: ancho, height: 50, color: FONDO });
    page.drawRectangle({ x, y: y - 44, width: 3, height: 50, color: c });
    T(String(n), x + 10, y - 20, 18, fb, c);
    T(corta(l, f, 7.5, ancho - 14), x + 10, y - 36, 7.5, f, GRIS);
  });
  y -= 70;

  // Detalle por trabajador
  const col = { doc: M + 8, sit: M + 300, det: M + 400 };
  let grupo: string | undefined;
  for (const t of d.trabajadores) {
    if (t.grupo && t.grupo !== grupo) {
      grupo = t.grupo;
      const n = d.trabajadores.filter((x) => x.grupo === grupo).length;
      espacio(80);
      T(corta(grupo, fb, 12, A4.w - 2 * M - 90), M, y, 12, fb, ROJO);
      const c = `${n} trabajador${n === 1 ? '' : 'es'}`;
      T(c, A4.w - M - f.widthOfTextAtSize(c, 9), y, 9, f, GRIS);
      page.drawLine({ start: { x: M, y: y - 5 }, end: { x: A4.w - M, y: y - 5 }, thickness: 1, color: ROJO });
      y -= 24;
    }
    espacio(46 + 14 * Math.min(t.items.length, 3));
    page.drawRectangle({ x: M, y: y - 6, width: A4.w - 2 * M, height: 20, color: TINTA });
    T(corta(`${t.nombre}`, fb, 9.5, 300), M + 8, y, 9.5, fb, rgb(1, 1, 1));
    const der = `${rutFmt(t.rut)} · ${t.instalacion ?? 'Sin instalación'}${t.estado === 'LICENCIA' ? ' · Con licencia médica' : t.estado !== 'ACTIVO' ? ' · Desvinculado' : ''}`;
    T(corta(der, f, 8, 230), A4.w - M - 8 - Math.min(f.widthOfTextAtSize(limpiar(der), 8), 230), y, 8, f, rgb(1, 1, 1));
    y -= 20;
    for (const it of t.items) {
      espacio(14);
      T(corta(it.documento, f, 8.5, 285), col.doc, y, 8.5);
      T(it.situacion, col.sit, y, 8.5, fb, COLOR[it.situacion]);
      T(corta(it.detalle, f, 8, A4.w - M - col.det), col.det, y, 8, f, GRIS);
      page.drawLine({ start: { x: M, y: y - 4 }, end: { x: A4.w - M, y: y - 4 }, thickness: 0.5, color: LINEA });
      y -= 14;
    }
    y -= 10;
  }
  if (!d.trabajadores.length) T('Sin documentación pendiente.', M, y, 11, fb);

  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    const s = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(limpiar(s), { x: A4.w - M - f.widthOfTextAtSize(limpiar(s), 8), y: M - 14, size: 8, font: f, color: GRIS });
  });
  return pdf.save();
}
