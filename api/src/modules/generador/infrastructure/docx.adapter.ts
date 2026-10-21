import AdmZip from 'adm-zip';
import { sustituirVariables, variablesRequeridas } from '../domain/plantilla-docx';

/**
 * Puente entre el .docx (un ZIP) y las funciones puras de sustitución. Aquí
 * vive la única dependencia nueva del proyecto (`adm-zip`), autorizada por el
 * prompt para este módulo. Abre el paquete, pasa `word/document.xml` por la
 * normalización de runs y lo reempaqueta sin tocar el resto de partes.
 */

const PARTE_PRINCIPAL = 'word/document.xml';

export function variablesDeDocx(contenido: Buffer): string[] {
  const zip = new AdmZip(contenido);
  const xml = zip.getEntry(PARTE_PRINCIPAL)?.getData().toString('utf8');
  if (!xml) throw new Error('El .docx no contiene word/document.xml: ¿es un documento de Word válido?');
  return variablesRequeridas(xml);
}

export function rellenarDocx(contenido: Buffer, valores: Record<string, string>): Buffer {
  const zip = new AdmZip(contenido);
  const entrada = zip.getEntry(PARTE_PRINCIPAL);
  if (!entrada) {
    throw new Error('El .docx no contiene word/document.xml: ¿es un documento de Word válido?');
  }
  const xml = entrada.getData().toString('utf8');
  const nuevo = sustituirVariables(xml, valores);
  zip.updateFile(PARTE_PRINCIPAL, Buffer.from(nuevo, 'utf8'));
  return zip.toBuffer();
}
