/**
 * Clasificación de un documento escaneado: qué tipo es, de quién y qué fechas trae.
 * Trabaja sobre el texto (digital u OCR) de cada página; todo es heurístico y la pantalla
 * siempre deja corregir antes de cargar.
 */
import { rutValido } from './rut';

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7E]+/g, ' ').replace(/\s+/g, ' ').toUpperCase();

/** Palabras clave por tipo. Las más específicas primero: ante empate gana la primera. */
export const REGLAS: [string, RegExp[]][] = [
  // Comprobantes de feriado: no son un tipo de la plataforma (no se registran); se reconocen para no confundirlos con contratos.
  ['_feriado', [/COMPROBANTE DE FERIADO|FERIADO LEGAL|HARA USO .{0,20}VACACIONES/]],
  ['licencia', [/LICENCIA MEDICA/, /REPOSO/, /COMPIN|ISAPRE|FONASA/]],
  ['finiquito', [/FINIQUITO/, /TERMINO DE LA RELACION LABORAL|CAUSAL/]],
  ['dictamen_1315', [/CARTA DE (AVISO|DESPIDO|TERMINO)|AVISO DE TERMINO/, /ARTICULO 16[012]|ART\.? ?16[012]/, /CORREOS DE CHILE|CARTA CERTIFICADA/]],
  ['anexo_traslado', [/ANEXO.{0,40}TRASLADO/]],
  ['anexo_vinculacion', [/ANEXO DE VINCULACION|VINCULACION/]],
  ['anexo', [/ANEXO (DE|AL) CON/]],
  ['contrato', [/CONTRATO (DE TRABAJO|INDIVIDUAL)/, /EMPLEADOR/, /TRABAJADOR/]],
  ['os10', [/O\.?S\.? ?-? ?10\b|OS10/, /CURSO DE (FORMACION|PERFECCIONAMIENTO)|GUARDIA DE SEGURIDAD/, /APROBAD|CERTIFICA/]],

  ['antecedentes', [/CERTIFICADO DE ANTECEDENTES/, /REGISTRO CIVIL/]],
  // Después de antecedentes (también dice «Registro Civil»): ante empate gana el primero.
  ['carnet', [/CEDULA DE|ID ?CHL|IN ?CHL|(<.*){8}/, /REPUBLICA DE CHILE|REGISTRO CIVIL/, /NACIONALIDAD|FECHA DE VENCIMIENTO|NACIO EN/]],
  ['licencia_conducir', [/LICENCIA DE (CONDUCTOR|CONDUCIR)/, /CLASE [ABCDE]/]],
  ['previred', [/PREVIRED/, /COTIZACIONES/]],
  ['liquidacion', [/LIQUIDACION DE (SUELDO|REMUNERACIONES)|SUELDO BASE/, /TOTAL (IMPONIBLE|HABERES)|LIQUIDO A PAGAR|ALCANCE LIQUIDO/]],
  ['asistencia', [/REGISTRO DE ASISTENCIA|LIBRO DE ASISTENCIA|CONTROL DE ASISTENCIA/]],
  ['examenes', [/EXAMEN(ES)? (PRE ?)?OCUPACIONAL|EVALUACION (PRE ?)?OCUPACIONAL|BATERIA/, /APTO|MUTUAL|ACHS|\bIST\b/]],
  ['epp', [/ELEMENTOS DE PROTECCION PERSONAL|\bE\.?P\.?P\b/, /ENTREGA/]],
  ['riohs', [/REGLAMENTO INTERNO/, /HIGIENE Y SEGURIDAD/]],
  ['irl', [/INFORMACION DE (LOS )?RIESGOS LABORALES|\bIRL\b|DERECHO A SABER|OBLIGACION DE INFORMAR/]],
  ['iper', [/\bM?IPER\b|IDENTIFICACION DE PELIGROS/, /MATRIZ/]],
  ['minsal', [/MINSAL/, /PROTOCOLO/]],
  ['pts', [/PROCEDIMIENTO DE TRABAJO SEGURO|\bPTS\b/]],
  ['pgrd', [/PGRD|GESTION DEL RIESGO DE DESASTRES|PL-GOS-020/]],
  ['ptpr', [/PROGRAMA DE TRABAJO EN PREVENCION|PR-GOS-021/]],
  ['extintores', [/EXTINTOR/]],
  ['charla_acceso', [/CONTROL DE ACCESOS?/, /VIOLENCIA/]],
  ['emergencia', [/PLAN DE EMERGENCIA/]],
  ['manip_alimentos', [/MANIPULACION DE ALIMENTOS/]],
];

/**
 * Puntaje por tipo. La primera expresión es el «título» y es obligatoria: vale 1 si está en el
 * encabezado (primeros 450 caracteres, donde va el título) y 0,4 si aparece más abajo (p. ej. un
 * finiquito menciona «contrato de trabajo» en el cuerpo). Cada expresión secundaria suma 0,15.
 */
export function puntajes(texto: string) {
  const t = norm(texto), cabeza = t.slice(0, 450);
  return REGLAS.map(([clave, [titulo, ...resto]]) => {
    const base = titulo.test(cabeza) ? 1 : titulo.test(t) ? 0.4 : 0;
    return { clave, puntaje: base && base + resto.filter((re) => re.test(t)).length * 0.15 };
  }).filter((x) => x.puntaje > 0).sort((a, b) => b.puntaje - a.puntaje);
}

/** RUT válidos (con dígito verificador correcto) en el texto, normalizados 12345678-9. */
export function ruts(texto: string): string[] {
  const out = new Set<string>();
  for (const m of norm(texto).matchAll(/(?<![\d.])(\d{1,2}[.,]?\d{3}[.,]?\d{3})\s*-\s*([\dK])(?![\dA-Z])/g)) {
    const r = `${m[1].replace(/[.,]/g, '')}-${m[2]}`;
    if (rutValido(r)) out.add(r);
  }
  // Zona MRZ de la cédula: «...19758688<5...».
  for (const m of norm(texto).replace(/ /g, '').matchAll(/(?<!\d)(\d{7,8})<([\dK])(?![\dA-Z])/g)) if (rutValido(`${m[1]}-${m[2]}`)) out.add(`${m[1]}-${m[2]}`);
  return [...out];
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
// «5 de octubre de 2026», «13 MAYO 2029», «14 OCT 2025» (cédulas): mes completo o abreviado, «de» opcional.
const FECHA = /(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})\b|(\d{1,2})\s+(?:DE\s+)?(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)[A-Z]*\.?\s+(?:DE(?:L)?\s+)?(\d{4})/g;

/** Fechas del texto (AAAA-MM-DD) con su posición. Descarta las imposibles. */
export function fechas(texto: string) {
  const t = norm(texto), out: { iso: string; pos: number }[] = [];
  for (const m of t.matchAll(FECHA)) {
    let d: number, mes: number, a: number;
    if (m[1]) { d = +m[1]; mes = +m[2]; a = +m[3]; if (a < 100) a += 2000; }
    else { d = +m[4]; mes = m[5] === 'SET' ? 9 : MESES.findIndex((x) => x.startsWith(m[5])) + 1; a = +m[6]; }
    if (mes < 1 || mes > 12 || d < 1 || d > 31 || a < 1950 || a > 2100) continue;
    out.push({ iso: `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`, pos: m.index! });
  }
  return out;
}

/** Emisión y vencimiento sugeridos: por etiqueta cercana; si no hay, la primera fecha razonable es la emisión. */
export function fechasSugeridas(texto: string, hoy = new Date().toISOString().slice(0, 10)) {
  const t = norm(texto), fs = fechas(texto).filter((f) => f.iso >= '1990-01-01');
  const cerca = (re: RegExp) => {
    for (const m of t.matchAll(re)) {
      const f = fs.find((x) => x.pos >= m.index! && x.pos - m.index! < 60);
      if (f) return f.iso;
    }
    return null;
  };
  const vencimiento = cerca(/VENCE|VENCIMIENTO|VALID[OA] HASTA|VIGENTE HASTA|VIGENCIA HASTA|FECHA DE (EXPIRACION|CADUCIDAD)/g);
  const emision = cerca(/EMISION|EMITID|OTORGAMIENTO|FECHA DE (APROBACION|EXAMEN|ENTREGA|CERTIFICACION)|FECHA:?|EN [A-Z]+, A/g)
    ?? fs.find((f) => f.iso <= hoy && f.iso !== vencimiento)?.iso ?? null;
  return { emision, vencimiento };
}

export interface Pagina { texto: string; ocr: boolean }
export interface Grupo { desde: number; hasta: number; clave: string | null; puntaje: number; alternativas: string[]; ruts: string[]; texto: string }

/**
 * Agrupa páginas consecutivas en documentos: una página empieza documento nuevo si su tipo es claro
 * (puntaje alto) y distinto del anterior, o si trae otro RUT de trabajador. Las páginas sin señal
 * (reversos, continuaciones) se pegan al documento anterior.
 */
export function agrupar(paginas: Pagina[], esTrabajador: (rut: string) => boolean): Grupo[] {
  const grupos: Grupo[] = [];
  paginas.forEach((p, i) => {
    const ps = puntajes(p.texto), mejor = ps[0];
    const rs = ruts(p.texto).filter(esTrabajador);
    const fuerte = mejor && mejor.puntaje >= 1; // título en el encabezado
    const g = grupos[grupos.length - 1];
    const otroTipo = fuerte && g && g.clave !== mejor.clave && !(g.clave === null);
    const otraPersona = g && rs.length > 0 && g.ruts.length > 0 && !rs.some((r) => g.ruts.includes(r));
    if (!g || otroTipo || otraPersona) {
      grupos.push({ desde: i, hasta: i, clave: mejor?.clave ?? null, puntaje: mejor?.puntaje ?? 0, alternativas: ps.slice(1, 4).map((x) => x.clave), ruts: rs, texto: p.texto });
    } else {
      g.hasta = i;
      g.texto += '\n' + p.texto;
      g.ruts = [...new Set([...g.ruts, ...rs])];
      if (!g.clave && mejor) { g.clave = mejor.clave; g.puntaje = mejor.puntaje; g.alternativas = ps.slice(1, 4).map((x) => x.clave); }
    }
  });
  return grupos;
}

/** Pista por nombre de archivo («cedula_Gonzalez_Hidalgo.pdf», «EPP JUAN.pdf»): se usa solo si el contenido no alcanzó. */
const SIGLAS: [RegExp, string][] = [
  [/CEDULA|CARNET|\bCI\b/, 'carnet'], [/FINIQUITO/, 'finiquito'], [/ANEXO.*VINCUL/, 'anexo_vinculacion'], [/ANEXO.*TRASLADO/, 'anexo_traslado'],
  [/ANEXO/, 'anexo'], [/CONTRATO|CTTO/, 'contrato'], [/OS ?10/, 'os10'], [/\bEPP\b/, 'epp'], [/\bCDI\b/, 'charla_acceso'], [/\bIRL\b/, 'irl'],
  [/M?IPER/, 'iper'], [/MINSAL/, 'minsal'], [/\bPTS\b/, 'pts'], [/RIOHS|REGLAMENTO/, 'riohs'], [/LIQUIDACION/, 'liquidacion'], [/PREVIRED/, 'previred'],
  [/LICENCIA MEDICA|LME/, 'licencia'], [/EXAMEN/, 'examenes'], [/ANTECEDENTES/, 'antecedentes'], [/EXTINTOR|\bEXT\b/, 'extintores'],
];
export const claveDeArchivo = (nombre: string) => {
  const n = norm(nombre.replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' '));
  return SIGLAS.find(([re]) => re.test(n))?.[1] ?? null;
};
