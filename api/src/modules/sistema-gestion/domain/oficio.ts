/**
 * Oficio de aprobación: la última página que se agrega a un documento del SGI
 * cuando lo firma el Gerente General. Funciones puras (texto y XML de Word), sin
 * Prisma ni S3, para poder probarlas sin infraestructura.
 *
 * El formato sale del prototipo «PR-GOS-001 con oficio de aprobación»: mismo
 * texto, mismos espaciados y Arial 11. Cambios respecto del prototipo, pedidos
 * por el usuario: sin la segunda firma («Firma: ___ Fecha: ___»), con la firma
 * digital sobre la línea y con el nombre y RUT del firmante.
 */

/** Marca del bloque en el documento: permite reemplazarlo si se firma de nuevo. */
export const MARCA_OFICIO = 'nexus_oficio';
const ID_MARCA = 9101;
const ID_IMAGEN = 9102;
export const RID_FIRMA = 'rIdNexusFirma';

/** Palabra con que se nombra cada tipo de documento en el texto del oficio. */
const TIPO_OFICIO: Record<string, { nombre: string; f: boolean }> = {
  manual: { nombre: 'manual', f: false },
  procedimiento: { nombre: 'procedimiento', f: false },
  instructivo: { nombre: 'instructivo', f: false },
  politica: { nombre: 'política', f: true },
  matriz: { nombre: 'matriz', f: true },
  plan: { nombre: 'plan', f: false },
  programa: { nombre: 'programa', f: false },
  registro: { nombre: 'registro', f: false },
  formulario: { nombre: 'formulario', f: false },
  mapa: { nombre: 'mapa', f: false },
  externo: { nombre: 'documento', f: false },
  lista: { nombre: 'lista', f: true },
};

// ── Lectura del documento ───────────────────────────────────────────────

const ENTIDADES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };

/** Texto de cada párrafo de un XML de Word, en orden. */
export function parrafosDe(xml: string): string[] {
  return xml.split('</w:p>').map((p) =>
    [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
      .map((m) => m[1])
      .join('')
      .replace(/&(?:amp|lt|gt|quot|apos);/g, (e) => ENTIDADES[e])
      .trim(),
  );
}

/** Primer párrafo con texto después de la etiqueta que cumpla `etiqueta`. */
function despuesDe(ps: string[], etiqueta: RegExp): string | undefined {
  const i = ps.findIndex((t) => etiqueta.test(t));
  if (i < 0) return undefined;
  return ps.slice(i + 1).find((t) => t !== '');
}

export interface DatosDocumento {
  codigo?: string;
  nombre?: string;
  /** Dos dígitos: '01'. */
  revision?: string;
}

/**
 * Lo que el documento dice de sí mismo: el NOMBRE del cuadro de portada, y el
 * CÓDIGO y la VERSIÓN del encabezado. Lo que no encuentre queda `undefined` y
 * quien llama decide con qué reemplazarlo.
 */
export function leerDatosDocumento(documentXml: string, headerXml: string): DatosDocumento {
  const cuerpo = parrafosDe(documentXml);
  const enc = parrafosDe(headerXml);

  const codigo = despuesDe(enc, /^C[OÓ]DIGO:?$/i)?.match(/[A-Z]{2,3}-[A-Z]{3,4}-\d{3}/)?.[0];
  // Algunas portadas no traen el cuadro NOMBRE: entonces vale el título del encabezado (lo que está antes de FECHA).
  const iFecha = enc.findIndex((t) => /^FECHA:?$/i.test(t));
  const tituloEncabezado = iFecha > 0 ? enc.slice(0, iFecha).filter((t) => t !== '').join(' ') : '';
  const nombre = despuesDe(cuerpo, /^NOMBRE:?$/i) ?? (tituloEncabezado || undefined);

  // La versión suele venir partida en celdas de un dígito ('0', '1').
  let revision: string | undefined;
  const i = enc.findIndex((t) => /^VERSI[OÓ]N:?$/i.test(t));
  if (i >= 0) {
    let dig = '';
    for (const t of enc.slice(i + 1)) {
      if (t === '') continue;
      if (!/^\d{1,2}$/.test(t) || dig.length >= 2) break;
      dig += t;
    }
    if (dig) revision = dig.padStart(2, '0').slice(-2);
  }
  return { codigo, nombre, revision };
}

// ── Texto ───────────────────────────────────────────────────────────────

const ACENTOS: Record<string, string> = {
  POLITICA: 'POLÍTICA', POLITICAS: 'POLÍTICAS', ANALISIS: 'ANÁLISIS', AREA: 'ÁREA', AREAS: 'ÁREAS',
  TECNICA: 'TÉCNICA', TECNICO: 'TÉCNICO', TECNICAS: 'TÉCNICAS', METODO: 'MÉTODO', METODOS: 'MÉTODOS',
  CODIGO: 'CÓDIGO', DIAGNOSTICO: 'DIAGNÓSTICO', ESTRATEGICO: 'ESTRATÉGICO', ESTRATEGICA: 'ESTRATÉGICA',
  ECONOMICO: 'ECONÓMICO', SISTEMATICA: 'SISTEMÁTICA', PUBLICA: 'PÚBLICA', PRACTICA: 'PRÁCTICA',
  ESPECIFICO: 'ESPECÍFICO', ESPECIFICA: 'ESPECÍFICA', UNION: 'UNIÓN', NUMERO: 'NÚMERO',
};

/**
 * Los títulos de las portadas vienen sin tildes («INFORMACION»). Se restauran
 * con una regla (-CION, -SION, -STION) y una lista corta; no es un corrector: lo que no
 * cubra se queda como está en el documento.
 */
export function acentuar(textoMayus: string): string {
  return textoMayus.replace(/[A-ZÁÉÍÓÚÑ0-9]+/g, (w) => ACENTOS[w] ?? w.replace(/(CI|SI|XI|STI)ON$/, '$1ÓN'));
}

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'o', 'u', 'a', 'en', 'con', 'para', 'por']);
const SIGLAS = new Set(['SGOSP', 'OSP', 'SGI', 'ISO', 'SST', 'EPP', 'IPER', 'IPERC', 'FODA', 'RIOHS', 'IRL', 'PTS', 'SGC', 'RR', 'HH']);

/** «PROCEDIMIENTO CONTROL DE INFORMACIÓN» → «Procedimiento Control de Información». */
export function tituloLegible(mayus: string): string {
  return mayus.trim().split(/\s+/).map((w, i) => {
    const base = w.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9_]/g, '');
    if (SIGLAS.has(base.toUpperCase()) || /\d/.test(base)) return w;
    const l = w.toLowerCase();
    if (i > 0 && PARTICULAS.has(l)) return l;
    return l.charAt(0).toUpperCase() + l.slice(1);
  }).join(' ');
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Día, mes y año de `d` en la zona horaria de la plataforma (Chile). */
export function partesFechaChile(d: Date): { dia: number; mes: number; anio: number } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(d).reduce<Record<string, number>>((a, x) => (x.type === 'literal' ? a : { ...a, [x.type]: Number(x.value) }), {});
  return { dia: p.day, mes: p.month, anio: p.year };
}

/** «30 de octubre de 2026» */
export function fechaLarga(d: Date): string {
  const { dia, mes, anio } = partesFechaChile(d);
  return `${dia} de ${MESES[mes - 1]} de ${anio}`;
}

export const numeroOficio = (numero: number, anio: number) => `GOS-${String(numero).padStart(3, '0')}/${anio}`;

// ── XML del oficio ──────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const RPR = (b: boolean) =>
  `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/>${b ? '<w:b/>' : ''}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="es-CL" w:eastAsia="es-CL"/></w:rPr>`;

const run = (t: string, b = false) => `<w:r>${RPR(b)}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;

interface OpcionesParrafo {
  antes?: number; despues?: number; izq?: number; der?: number;
  jc?: 'left' | 'right' | 'center' | 'both'; keepNext?: boolean; saltoPagina?: boolean;
}
const par = (contenido: string, o: OpcionesParrafo = {}) =>
  `<w:p><w:pPr>${o.saltoPagina ? '<w:pageBreakBefore/>' : ''}${o.keepNext ? '<w:keepNext/>' : ''}` +
  `<w:spacing w:before="${o.antes ?? 0}" w:after="${o.despues ?? 0}" w:line="240" w:lineRule="auto"/>` +
  `<w:ind w:left="${o.izq ?? 357}" w:right="${o.der ?? 266}"/><w:jc w:val="${o.jc ?? 'left'}"/>${RPR(false)}</w:pPr>${contenido}</w:p>`;

/**
 * La firma va en línea, centrada. La raya ya viene dibujada dentro del PNG (con
 * la firma cruzándola y el fondo transparente): así Word y el visor del
 * navegador la muestran idéntica, sin depender de imágenes flotantes.
 */
function imagenFirma(cx: number, cy: number) {
  return (
    `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${ID_IMAGEN}" name="Firma digital" descr="Firma del Gerente General"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="firma.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${RID_FIRMA}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  );
}

export interface ParamsOficio {
  numero: number;
  fecha: Date;
  /** Clave de tipo del SGI: 'procedimiento', 'politica', 'manual'… */
  tipo: string;
  codigo: string;
  /** Título del documento tal como lo escribe su portada (mayúsculas). */
  nombre: string;
  /** Dos dígitos. */
  revision: string;
  firmante: { nombre: string; rut: string; cargo: string; empresa: string };
  /** Tamaño de la imagen en EMU (1 cm = 360000). */
  imagen: { cx: number; cy: number };
}

/** Tamaño fijo de la firma en todo documento firmado (Word, PDF y Excel): 8,2 × 3,4 cm. */
export const FIRMA_CM = { ancho: 8.2, alto: 3.4 };
export const FIRMA_EMU = { cx: Math.round(FIRMA_CM.ancho * 360_000), cy: Math.round(FIRMA_CM.alto * 360_000) };

/** El texto del oficio, sin formato: lo usan los tres renderizadores (Word, PDF y Excel). */
export interface ContenidoOficio {
  /** «OFICIO N° GOS-001/2026» */
  titulo: string;
  /** «Santiago, 30 de octubre de 2026» */
  lugarFecha: string;
  de: string;
  a: string;
  ref: string;
  /** Cuerpo: tres párrafos, el agradecimiento y la despedida. */
  parrafos: string[];
  firmante: { nombre: string; rut: string; cargo: string; empresa: string };
  anexo: string;
  cc: string;
}

export function contenidoOficio(p: ParamsOficio): ContenidoOficio {
  const t = TIPO_OFICIO[p.tipo] ?? { nombre: 'documento', f: false };
  const del = t.f ? 'de la' : 'del';
  const este = t.f ? 'esta' : 'este';
  const delPresente = t.f ? 'de la presente' : 'del presente';
  const nombreMayus = acentuar(p.nombre.toUpperCase());
  const ref = `${p.codigo} – ${tituloLegible(nombreMayus)}`;
  return {
    titulo: `OFICIO N° ${numeroOficio(p.numero, partesFechaChile(p.fecha).anio)}`,
    lugarFecha: `Santiago, ${fechaLarga(p.fecha)}`,
    de: `Gerencia General – ${p.firmante.empresa}`,
    a: 'Equipo del Sistema de Gestión de OSP (SGOSP)',
    ref: `Aprobación del ${ref}, Revisión ${p.revision}`,
    parrafos: [
      `Por medio del presente, la Gerencia General de ${p.firmante.empresa} comunica la aprobación formal ${del} ${t.nombre} ${p.codigo} – ${nombreMayus}, en su Revisión ${p.revision}, correspondiente al Sistema de Gestión de Operaciones de Seguridad Privada (SGOSP).`,
      `La presente revisión ha sido revisada por el Equipo del SGOSP y aprobada por el ${p.firmante.cargo}, conforme a lo establecido en el procedimiento de control de información documentada (PR-GOS-001). Desde la fecha de este oficio, el documento se encuentra vigente y debe ser registrado en el Control de Cambios y en la Lista Maestra de Documentos.`,
      `En consecuencia, se instruye al Equipo del SGOSP proceder con la distribución de la versión vigente, retirar los documentos obsoletos y mantener disponible la versión vigente en los puntos de uso, dando cumplimiento a lo establecido en ${este} ${t.nombre}.`,
      `Se agradece el compromiso de todas las áreas con el cumplimiento ${delPresente} ${t.nombre}.`,
      'Sin otro particular, saluda atentamente a usted.',
    ],
    firmante: p.firmante,
    anexo: `${ref}, Rev. ${p.revision}`,
    cc: 'Archivo SGOSP / Lista Maestra de Documentos',
  };
}

/** Los párrafos del oficio en XML de Word, envueltos en una marca para poder reemplazarlos. */
export function construirOficio(p: ParamsOficio): string {
  const c = contenidoOficio(p);
  const J = 'both' as const;
  const [p1, p2, p3, gracias, despedida] = c.parrafos;
  const cuerpo = [
    par(run(c.titulo, true), { saltoPagina: true, antes: 360, despues: 300 }),
    par(run(c.lugarFecha), { despues: 360, jc: 'right' }),
    par(run('DE: ', true) + run(c.de), { despues: 80 }),
    par(run('A: ', true) + run(c.a), { despues: 80 }),
    par(run('REF.: ', true) + run(c.ref), { despues: 360 }),
    par(run(p1), { despues: 200, jc: J }),
    par(run(p2), { despues: 200, jc: J }),
    par(run(p3), { despues: 200, jc: J }),
    par(run(gracias), { despues: 200, jc: J }),
    par(run(despedida), { despues: 360, jc: J }),
    // Bloque de firma: una sola firma (la del Gerente General).
    par(run('Aprobado por:'), { keepNext: true, izq: 0 }),
    par(imagenFirma(p.imagen.cx, p.imagen.cy), { keepNext: true, izq: 0, der: 0, despues: 60, jc: 'center' }),
    par(run(c.firmante.nombre), { keepNext: true, izq: 0, der: 0, jc: 'center' }),
    par(run(`RUT: ${c.firmante.rut}`), { keepNext: true, izq: 0, der: 0, jc: 'center' }),
    par(run(c.firmante.cargo, true), { keepNext: true, izq: 0, der: 0, jc: 'center' }),
    par(run(c.firmante.empresa), { izq: 0, der: 0, despues: 360, jc: 'center' }),
    par(run('Anexo: ', true) + run(c.anexo), { izq: 0, despues: 60 }),
    par(run('c.c.: ', true) + run(c.cc), { izq: 0 }),
  ].join('');

  return `<w:bookmarkStart w:id="${ID_MARCA}" w:name="${MARCA_OFICIO}"/>${cuerpo}<w:bookmarkEnd w:id="${ID_MARCA}"/>`;
}

/** Quita un oficio anterior (si el documento ya se firmó antes). */
export function quitarOficio(documentXml: string): string {
  return documentXml.replace(
    new RegExp(`<w:bookmarkStart[^>]*w:name="${MARCA_OFICIO}"[^>]*/>[\\s\\S]*?<w:bookmarkEnd w:id="${ID_MARCA}"/>`),
    '',
  );
}

/** Ancho y alto en píxeles de un PNG (cabecera IHDR). */
export function dimensionesPng(png: Buffer): { ancho: number; alto: number } {
  if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) throw new Error('La firma no es un PNG válido');
  return { ancho: png.readUInt32BE(16), alto: png.readUInt32BE(20) };
}
