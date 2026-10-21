import AdmZip from 'adm-zip';

/**
 * Arma un .docx VÁLIDO desde cero (sin librerías de Word): logo institucional
 * arriba, título, cuerpo en párrafos y un bloque de firmas estándar. Los
 * marcadores `{{VARIABLE}}` del cuerpo y del bloque de firmas se dejan
 * literales para que `rellenarDocx` los sustituya al generar el documento de
 * cada trabajador.
 *
 * Es deliberadamente simple: texto plano, un tipo de letra, sin tablas. Lo que
 * importa es que el paquete abra en Word/LibreOffice y que la sustitución de
 * variables siga funcionando igual que con una plantilla subida.
 */

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FUENTE = 'Times New Roman';

/** Un `<w:r>` (fragmento de texto) con sus propiedades. */
function run(texto: string, opts: { negrita?: boolean; tam?: number } = {}, br = false) {
  const tam = opts.tam ?? 22; // half-points → 11pt
  return `<w:r><w:rPr><w:rFonts w:ascii="${FUENTE}" w:hAnsi="${FUENTE}"/>${opts.negrita ? '<w:b/>' : ''}<w:sz w:val="${tam}"/></w:rPr>${br ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(texto)}</w:t></w:r>`;
}

/** Un párrafo con varias líneas (`\n` → salto de línea dentro del párrafo). */
function parrafo(texto: string, opts: { negrita?: boolean; centrado?: boolean; justificado?: boolean; tam?: number } = {}) {
  const runs = texto.split('\n').map((linea, i) => run(linea, opts, i > 0)).join('');
  const jc = opts.centrado ? '<w:jc w:val="center"/>' : opts.justificado ? '<w:jc w:val="both"/>' : '';
  return `<w:p><w:pPr>${jc}<w:spacing w:after="120"/></w:pPr>${runs}</w:p>`;
}

/**
 * Párrafo de cláusula: si empieza con un encabezado en mayúsculas terminado en
 * punto (`PRIMERO: NATURALEZA DE LOS SERVICIOS.`), ese tramo va en negrita y el
 * resto normal. Cuerpo justificado, como un contrato.
 */
function parrafoCuerpo(bloque: string): string {
  const m = bloque.match(/^([A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ\s]{2,}:\s[^.]*\.)(\s*)([\s\S]*)$/);
  if (m) {
    const encabezado = run(m[1], { negrita: true });
    const resto = m[3] ? ' ' + m[3] : '';
    const restoRuns = resto
      ? resto.split('\n').map((l, i) => run(l, {}, i > 0)).join('')
      : '';
    return `<w:p><w:pPr><w:jc w:val="both"/><w:spacing w:after="120"/></w:pPr>${encabezado}${restoRuns}</w:p>`;
  }
  return parrafo(bloque, { justificado: true });
}

const parrafoVacio = () => '<w:p/>';

function imagenLogo(anchoEmu: number, altoEmu: number) {
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr><w:r><w:drawing>
<wp:inline distT="0" distB="0" distL="0" distR="0">
<wp:extent cx="${anchoEmu}" cy="${altoEmu}"/>
<wp:docPr id="1" name="logo"/>
<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:nvPicPr><pic:cNvPr id="1" name="logo"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${anchoEmu}" cy="${altoEmu}"/></a:xfrm>
<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

export interface PlantillaCompuesta {
  titulo: string;
  /** Texto con `{{VARIABLE}}`. Doble salto de línea = párrafo nuevo. */
  cuerpo: string;
  logo: { datos: Buffer; ext: 'png' | 'jpg' | 'jpeg' };
}

/**
 * Bloque de firmas fijo. Deja los marcadores para que se rellenen por
 * trabajador. Formato estándar: línea, nombre, RUT y rol debajo.
 */
const LINEA_FIRMA = '_______________________________________';

function bloqueFirmas(): string {
  return [
    parrafoVacio(),
    parrafoVacio(),
    parrafo(LINEA_FIRMA),
    parrafo('{{EMPRESA_REPRESENTANTE}}', { negrita: true }),
    parrafo('RUT {{EMPRESA_RUT}}'),
    parrafo('Representante legal · {{EMPRESA_RAZON_SOCIAL}}', { tam: 18 }),
    parrafoVacio(),
    parrafoVacio(),
    parrafo(LINEA_FIRMA),
    parrafo('{{TRABAJADOR_NOMBRE}}', { negrita: true }),
    parrafo('RUT {{TRABAJADOR_RUT}}'),
    parrafo('Trabajador', { tam: 18 }),
  ].join('');
}

export function construirDocx(p: PlantillaCompuesta): Buffer {
  const extImg = p.logo.ext === 'jpg' ? 'jpeg' : p.logo.ext;
  const anchoPx = 170;
  const emuPorPx = 9525;
  const anchoEmu = anchoPx * emuPorPx;
  const altoEmu = Math.round(anchoEmu * 0.5); // proporción aproximada; Word reescala

  const cuerpoParrafos = p.cuerpo
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((bloque) => bloque.trim())
    .filter(Boolean)
    .map((bloque) => parrafoCuerpo(bloque))
    .join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
<w:body>
${imagenLogo(anchoEmu, altoEmu)}
${parrafo(p.titulo, { negrita: true, centrado: true, tam: 30 })}
${parrafoVacio()}
${cuerpoParrafos}
${bloqueFirmas()}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="${extImg}" ContentType="image/${extImg}"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.${extImg}"/>
</Relationships>`;

  const zip = new AdmZip();
  zip.addFile('[Content_Types].xml', Buffer.from(contentTypes, 'utf8'));
  zip.addFile('_rels/.rels', Buffer.from(rels, 'utf8'));
  zip.addFile('word/document.xml', Buffer.from(documentXml, 'utf8'));
  zip.addFile('word/_rels/document.xml.rels', Buffer.from(docRels, 'utf8'));
  zip.addFile(`word/media/logo.${extImg}`, p.logo.datos);
  return zip.toBuffer();
}

/** Variables de sistema que el bloque de firmas resuelve solo. */
export const VARIABLES_FIRMA = [
  { clave: 'EMPRESA_REPRESENTANTE', origen: 'sistema' as const, fuente: 'company.representante', obligatoria: true },
  { clave: 'EMPRESA_RUT', origen: 'sistema' as const, fuente: 'company.rut', obligatoria: true },
  { clave: 'EMPRESA_RAZON_SOCIAL', origen: 'sistema' as const, fuente: 'company.razonSocial', obligatoria: true },
  { clave: 'TRABAJADOR_NOMBRE', origen: 'sistema' as const, fuente: 'employee.nombreCompleto', obligatoria: true },
  { clave: 'TRABAJADOR_RUT', origen: 'sistema' as const, fuente: 'employee.rut', obligatoria: true },
];
