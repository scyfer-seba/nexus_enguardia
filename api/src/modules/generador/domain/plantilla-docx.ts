/**
 * Sustitución de variables en el XML de un .docx — funciones puras, sin
 * `adm-zip` ni sistema de archivos: operan sobre strings y se prueban sin
 * abrir un documento real.
 *
 * EL PROBLEMA REAL: Word parte los marcadores `{{VARIABLE}}` entre varios
 * `<w:r>` (runs) cuando el corrector ortográfico o un cambio de formato tocan
 * el texto. Un `String.replace` ingenuo no encuentra nada y el documento sale
 * con el marcador visible.
 *
 * LA SOLUCIÓN: se normalizan los runs **solo** de los párrafos que contienen
 * un marcador, reconstruyéndolos desde un mapa de posiciones y arrastrando el
 * `<w:rPr>` de cada run original. Un marcador partido entre un run en negrita y
 * uno normal se fusiona tomando el formato del primer run del tramo. Los
 * párrafos sin marcadores no se tocan: sus negritas y cursivas quedan intactas.
 */

const RE_PARRAFO = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const RE_RUN = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
const RE_RPR = /<w:rPr>[\s\S]*?<\/w:rPr>/;
const RE_TEXTO = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
const RE_MARCADOR = /\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g;

interface Run {
  rPr: string; // '' si el run no tenía propiedades
  texto: string;
}

const escaparXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const desescaparXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function extraerRuns(parrafo: string): Run[] {
  const runs: Run[] = [];
  for (const m of parrafo.matchAll(RE_RUN)) {
    const cuerpo = m[0];
    const rPr = cuerpo.match(RE_RPR)?.[0] ?? '';
    let texto = '';
    for (const t of cuerpo.matchAll(RE_TEXTO)) texto += desescaparXml(t[1]);
    runs.push({ rPr, texto });
  }
  return runs;
}

function construirRun(run: Run): string {
  if (run.texto === '') return '';
  return `<w:r>${run.rPr}<w:t xml:space="preserve">${escaparXml(run.texto)}</w:t></w:r>`;
}

/** ¿Qué variables `{{...}}` aparecen en el documento? (Únicas, en orden de aparición.) */
export function variablesRequeridas(xml: string): string[] {
  const vistas = new Set<string>();
  for (const m of xml.matchAll(RE_MARCADOR)) vistas.add(m[1]);
  return [...vistas];
}

/**
 * Reescribe un párrafo sustituyendo cada `{{VAR}}` por su valor, incluso si el
 * marcador está partido entre varios runs. Si `valores` no trae una variable,
 * el marcador se deja tal cual (lo detecta luego `variablesSinResolver`).
 */
export function sustituirEnParrafo(parrafo: string, valores: Record<string, string>): string {
  const runs = extraerRuns(parrafo);
  if (runs.length === 0) return parrafo;

  const completo = runs.map((r) => r.texto).join('');
  if (!completo.includes('{{')) return parrafo;

  // Mapa de offsets: para cada posición del texto concatenado, a qué run
  // pertenece y en qué posición local.
  const limites: number[] = [];
  let acc = 0;
  for (const r of runs) {
    limites.push(acc);
    acc += r.texto.length;
  }
  const runEnOffset = (offset: number): number => {
    let i = limites.length - 1;
    while (i > 0 && limites[i] > offset) i--;
    return i;
  };

  const nuevosTextos = runs.map((r) => r.texto);

  // Se procesan los marcadores de derecha a izquierda para no invalidar los
  // offsets de los que quedan por procesar.
  const marcadores = [...completo.matchAll(RE_MARCADOR)].reverse();
  for (const m of marcadores) {
    const nombre = m[1];
    if (!(nombre in valores)) continue;
    const ini = m.index!;
    const fin = ini + m[0].length;
    const ri = runEnOffset(ini);
    const rj = runEnOffset(fin - 1);
    const localIni = ini - limites[ri];
    const localFin = fin - limites[rj];

    if (ri === rj) {
      nuevosTextos[ri] =
        nuevosTextos[ri].slice(0, localIni) + valores[nombre] + nuevosTextos[ri].slice(localFin);
    } else {
      // El tramo partido se fusiona en el primer run; los intermedios y el
      // último quedan solo con lo que sobra a cada lado del marcador.
      nuevosTextos[ri] = nuevosTextos[ri].slice(0, localIni) + valores[nombre];
      for (let k = ri + 1; k < rj; k++) nuevosTextos[k] = '';
      nuevosTextos[rj] = nuevosTextos[rj].slice(localFin);
    }
  }

  const runsReconstruidos = runs
    .map((r, i) => construirRun({ rPr: r.rPr, texto: nuevosTextos[i] }))
    .join('');

  // Se reemplaza el bloque de runs del párrafo, dejando intacto <w:pPr> y todo
  // lo que no sea un run.
  let primero = true;
  return parrafo.replace(RE_RUN, () => {
    if (primero) {
      primero = false;
      return runsReconstruidos;
    }
    return '';
  });
}

/** Normaliza (reconstruye los runs de) todos los párrafos que tengan un marcador. */
export function normalizarParrafos(xml: string, valores: Record<string, string> = {}): string {
  return xml.replace(RE_PARRAFO, (p) => sustituirEnParrafo(p, valores));
}

/** Sustituye todas las variables del documento. Alias legible de `normalizarParrafos`. */
export function sustituirVariables(xml: string, valores: Record<string, string>): string {
  return normalizarParrafos(xml, valores);
}

/** Marcadores que quedaron sin sustituir tras aplicar `valores`. */
export function variablesSinResolver(xml: string, valores: Record<string, string>): string[] {
  return variablesRequeridas(xml).filter((v) => !(v in valores));
}
