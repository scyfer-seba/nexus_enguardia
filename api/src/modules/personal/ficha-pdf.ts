import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';

/**
 * «Ficha del trabajador» en PDF, formato estándar con el logo institucional. Solo datos
 * contractuales y de identificación: NUNCA sueldo ni cuenta bancaria (ni siquiera enmascarada).
 */
export interface DatosFicha {
  empresa: { nombre: string; rut: string; logo?: { datos: Buffer; mime: string } };
  generadoPor: string;
  trabajador: {
    rut: string; nombres: string; apellidos: string; fechaNacimiento: Date | null; direccion: string | null; comuna: string | null;
    email: string | null; telefono: string | null; afp: string | null; salud: string | null; estado: string;
    fechaIngreso: Date; fechaTermino: Date | null; cargo: string | null; instalacion: string | null; cliente: string | null; direccionInstalacion: string | null; supervisor: string | null;
  };
  documentos: { nombre: string; categoria: string; fechaEmision: Date | null; fechaVencimiento: Date | null }[];
}

/** Claves de los documentos que se resumen en la ficha. */
export const DOCS_FICHA = ['contrato', 'os10'];

/**
 * Arma los datos de la ficha desde lo que ya trae Prisma (trabajador con cargo, instalación y supervisor;
 * documentos con su tipo). Lo usan la descarga suelta y el expediente ZIP: así salen idénticas.
 */
export function datosFicha(
  t: any,
  empresa: { nombre: string; rut: string; config: unknown },
  generadoPor: string,
  docs: { tipo: { clave: string; nombre: string; categoria: string }; fechaEmision: Date | null; fechaVencimiento: Date | null }[],
): DatosFicha {
  const logo = (empresa.config as any)?.logo;
  return {
    empresa: { nombre: empresa.nombre, rut: empresa.rut, logo: logo?.base64 ? { datos: Buffer.from(logo.base64, 'base64'), mime: logo.mime as string } : undefined },
    generadoPor,
    trabajador: {
      ...t, cargo: t.cargo?.nombre ?? null, instalacion: t.instalacion?.nombre ?? null, cliente: t.instalacion?.cliente ?? null,
      direccionInstalacion: [t.instalacion?.direccion, t.instalacion?.comuna].filter(Boolean).join(', ') || null,
      supervisor: t.supervisor ? `${t.supervisor.nombres} ${t.supervisor.apellidos}` : null,
    },
    documentos: docs.filter((x) => DOCS_FICHA.includes(x.tipo.clave))
      .map((x) => ({ nombre: x.tipo.nombre, categoria: x.tipo.categoria, fechaEmision: x.fechaEmision, fechaVencimiento: x.fechaVencimiento }))
      .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.nombre.localeCompare(b.nombre)),
  };
}

const A4 = { w: 595.28, h: 841.89 }, M = 42;
const ROJO = rgb(0.78, 0.09, 0.13), TINTA = rgb(0.11, 0.12, 0.15), GRIS = rgb(0.42, 0.44, 0.48), LINEA = rgb(0.86, 0.87, 0.89);
const VERDE = rgb(0.1, 0.5, 0.25), AMBAR = rgb(0.7, 0.45, 0.05);

// Las fuentes estándar solo traen WinAnsi: lo que no esté se reemplaza en vez de romper el PDF.
const limpiar = (s: string) => s.normalize('NFC').replace(/[^\x20-\x7E\xA0-\xFF—–‘’“”•…]/g, '?');
const fecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('-') : '—');
const formatearRut = (r: string) => {
  const [n, dv] = r.split('-');
  return n ? `${n.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}` : r;
};
const ESTADOS: Record<string, string> = { ACTIVO: 'Activo', LICENCIA: 'Con licencia', FINIQUITADO: 'Finiquitado', SUSPENDIDO: 'Suspendido' };

function estadoDoc(venc: Date | null, hoy: Date) {
  if (!venc) return { t: 'Sin vencimiento', c: GRIS };
  const dias = Math.floor((venc.getTime() - hoy.getTime()) / 86_400_000);
  if (dias < 0) return { t: 'Vencido', c: ROJO };
  if (dias <= 30) return { t: 'Por vencer', c: AMBAR };
  return { t: 'Vigente', c: VERDE };
}

export async function construirFichaPdf(d: DatosFicha): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = d.empresa.logo
    ? await (d.empresa.logo.mime === 'image/jpeg' ? pdf.embedJpg(d.empresa.logo.datos) : pdf.embedPng(d.empresa.logo.datos))
    : null;
  const hoy = new Date();
  let page!: PDFPage;
  let y = 0;

  const texto = (s: string, x: number, yy: number, size: number, font: PDFFont = f, color = TINTA) =>
    page.drawText(limpiar(s), { x, y: yy, size, font, color });
  const recortar = (s: string, font: PDFFont, size: number, ancho: number) => {
    s = limpiar(s);
    if (font.widthOfTextAtSize(s, size) <= ancho) return s;
    while (s.length > 1 && font.widthOfTextAtSize(s + '…', size) > ancho) s = s.slice(0, -1);
    return s + '…';
  };

  /** Parte el texto en líneas que caben en `ancho` (corta por palabras; una palabra más larga se parte por letras). */
  const lineas = (s: string, font: PDFFont, size: number, ancho: number) => {
    const out: string[] = [];
    let cur = '';
    for (let w of limpiar(s).split(/\s+/).filter(Boolean)) {
      while (font.widthOfTextAtSize(w, size) > ancho) {
        let k = w.length - 1;
        while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > ancho) k--;
        if (cur) { out.push(cur); cur = ''; }
        out.push(w.slice(0, k)); w = w.slice(k);
      }
      const prueba = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(prueba, size) <= ancho) cur = prueba; else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    return out.length ? out : ['—'];
  };

  const nuevaPagina = () => {
    page = pdf.addPage([A4.w, A4.h]);
    if (logo) {
      let h = 38, w = (logo.width / logo.height) * h;
      if (w > 170) { h = (h * 170) / w; w = 170; }
      page.drawImage(logo, { x: M, y: A4.h - M - 44 + (44 - h) / 2, width: w, height: h });
    } else texto(d.empresa.nombre, M, A4.h - M - 20, 16, fb);
    const der = limpiar(d.empresa.nombre), rut = `RUT ${formatearRut(d.empresa.rut)}`;
    texto(der, A4.w - M - fb.widthOfTextAtSize(der, 10), A4.h - M - 14, 10, fb);
    texto(rut, A4.w - M - f.widthOfTextAtSize(rut, 9), A4.h - M - 27, 9, f, GRIS);
    page.drawLine({ start: { x: M, y: A4.h - M - 50 }, end: { x: A4.w - M, y: A4.h - M - 50 }, thickness: 2, color: ROJO });
    y = A4.h - M - 72;
  };
  const espacio = (alto: number) => { if (y - alto < M + 30) nuevaPagina(); };

  const seccion = (titulo: string) => {
    espacio(40);
    page.drawRectangle({ x: M, y: y - 4, width: A4.w - 2 * M, height: 18, color: TINTA });
    texto(titulo.toUpperCase(), M + 8, y + 1, 9, fb, rgb(1, 1, 1));
    y -= 24;
  };
  // Pares etiqueta/valor en dos columnas.
  const campos = (pares: [string, string | null | undefined][]) => {
    const ancho = (A4.w - 2 * M) / 2;
    for (let i = 0; i < pares.length; i += 2) {
      // Los valores largos (domicilio, instalación) se parten en líneas: nunca se cortan con «…».
      const fila = pares.slice(i, i + 2).map(([k, v]) => ({ k, l: lineas(v || '—', fb, 10, ancho - 14) }));
      const n = Math.max(...fila.map((c) => c.l.length));
      espacio(20 + n * 12);
      fila.forEach(({ k, l }, j) => {
        const x = M + j * ancho;
        texto(k, x + 4, y, 7.5, f, GRIS);
        l.forEach((ln, q) => texto(ln, x + 4, y - 12 - q * 12, 10, fb));
      });
      y -= 20 + n * 12;
      page.drawLine({ start: { x: M, y: y + 8 }, end: { x: A4.w - M, y: y + 8 }, thickness: 0.4, color: LINEA });
    }
    y -= 6;
  };

  nuevaPagina();
  const t = d.trabajador;
  texto('FICHA DEL TRABAJADOR', M, y, 17, fb);
  texto(`${t.nombres} ${t.apellidos}`, M, y - 20, 12, f, GRIS);
  y -= 46;

  seccion('Identificación');
  campos([
    ['Nombre completo', `${t.nombres} ${t.apellidos}`], ['RUT', formatearRut(t.rut)],
    ['Fecha de nacimiento', fecha(t.fechaNacimiento)], ['Teléfono', t.telefono],
    ['Correo electrónico', t.email], ['Domicilio', [t.direccion, t.comuna].filter(Boolean).join(', ')],
  ]);

  seccion('Antecedentes contractuales');
  const contrato = d.documentos.find((x) => /contrato de trabajo/i.test(x.nombre));
  campos([
    ['Cargo', t.cargo], ['Estado', ESTADOS[t.estado] ?? t.estado],
    ['Instalación', t.instalacion], ['Cliente', t.cliente],
    ['Dirección de la instalación', t.direccionInstalacion], ['Supervisor', t.supervisor],
    ['Fecha de ingreso', fecha(t.fechaIngreso)], ['Fecha de término', fecha(t.fechaTermino)],
    ['Contrato vigente hasta', contrato?.fechaVencimiento ? fecha(contrato.fechaVencimiento) : 'Indefinido / sin fecha'],
    ['Previsión', [t.afp && `AFP ${t.afp}`, t.salud].filter(Boolean).join(' · ')],
  ]);

  seccion('Documentación del expediente');
  const cols = [{ k: 'Documento', w: 245 }, { k: 'Emisión', w: 72 }, { k: 'Vencimiento', w: 78 }, { k: 'Estado', w: 0 }];
  cols[3].w = A4.w - 2 * M - cols[0].w - cols[1].w - cols[2].w;
  const cabecera = () => {
    let x = M;
    for (const c of cols) { texto(c.k, x + 4, y, 7.5, fb, GRIS); x += c.w; }
    y -= 6; page.drawLine({ start: { x: M, y }, end: { x: A4.w - M, y }, thickness: 0.8, color: TINTA }); y -= 13;
  };
  cabecera();
  if (!d.documentos.length) texto('Sin documentos cargados.', M + 4, y, 9.5, f, GRIS);
  for (const doc of d.documentos) {
    if (y - 18 < M + 30) { nuevaPagina(); cabecera(); }
    const e = estadoDoc(doc.fechaVencimiento, hoy);
    let x = M;
    texto(recortar(doc.nombre, f, 9.5, cols[0].w - 10), x + 4, y, 9.5); x += cols[0].w;
    texto(fecha(doc.fechaEmision), x + 4, y, 9.5); x += cols[1].w;
    texto(fecha(doc.fechaVencimiento), x + 4, y, 9.5); x += cols[2].w;
    texto(e.t, x + 4, y, 9.5, fb, e.c);
    page.drawLine({ start: { x: M, y: y - 6 }, end: { x: A4.w - M, y: y - 6 }, thickness: 0.4, color: LINEA });
    y -= 18;
  }

  // Pie en todas las páginas (necesita el total, por eso va al final).
  const pie = `${d.empresa.nombre} · Ficha del trabajador · Generada el ${fecha(hoy)} por ${d.generadoPor} · Documento confidencial`;
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: M + 14 }, end: { x: A4.w - M, y: M + 14 }, thickness: 0.4, color: LINEA });
    p.drawText(recortar(pie, f, 7.5, A4.w - 2 * M - 60), { x: M, y: M, size: 7.5, font: f, color: GRIS });
    const n = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(n, { x: A4.w - M - f.widthOfTextAtSize(n, 7.5), y: M, size: 7.5, font: f, color: GRIS });
  });
  return pdf.save();
}
