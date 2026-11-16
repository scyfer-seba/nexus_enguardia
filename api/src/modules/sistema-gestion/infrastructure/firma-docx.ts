import AdmZip from 'adm-zip';
import { MARCA_OFICIO, RID_FIRMA, leerDatosDocumento, quitarOficio, type DatosDocumento } from '../domain/oficio';

/** Un .docx abierto para leer sus datos de portada y, luego, agregarle el oficio. */
export class DocxSgi {
  private readonly zip: AdmZip;

  constructor(contenido: Buffer) {
    this.zip = new AdmZip(contenido);
    if (!this.zip.getEntry('word/document.xml')) throw new Error('El archivo no es un .docx válido');
  }

  /** Código, nombre y revisión que el propio documento declara en su portada y encabezado. */
  datos(): DatosDocumento {
    const doc = this.zip.readAsText('word/document.xml');
    // El encabezado que lleva CÓDIGO/VERSIÓN es el que referencia document.xml.rels; se leen todos y gana el que lo trae.
    const headers = this.zip.getEntries().filter((e) => /^word\/header\d*\.xml$/.test(e.entryName)).map((e) => e.getData().toString('utf8'));
    const leidos = headers.map((h) => leerDatosDocumento(doc, h));
    return {
      codigo: leidos.find((d) => d.codigo)?.codigo,
      nombre: leidos.find((d) => d.nombre)?.nombre,
      revision: leidos.find((d) => d.revision)?.revision,
    };
  }

  /**
   * Agrega el oficio como última página, con la firma incrustada. Si el
   * documento ya traía uno (firma anterior), lo reemplaza.
   */
  conOficio(oficioXml: string, firmaPng: Buffer): Buffer {
    let xml = quitarOficio(this.zip.readAsText('word/document.xml'));
    // El sectPr del cuerpo es el último; los que están dentro de párrafos son cortes de sección intermedios.
    const i = xml.lastIndexOf('<w:sectPr');
    if (i < 0) throw new Error('El documento no tiene la sección final esperada');
    xml = xml.slice(0, i) + oficioXml + xml.slice(i);
    this.poner('word/document.xml', Buffer.from(xml, 'utf8'));

    this.poner('word/media/nexus-firma.png', firmaPng);

    let rels = this.zip.readAsText('word/_rels/document.xml.rels');
    if (!rels.includes(`Id="${RID_FIRMA}"`)) {
      rels = rels.replace(
        '</Relationships>',
        `<Relationship Id="${RID_FIRMA}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/nexus-firma.png"/></Relationships>`,
      );
      this.poner('word/_rels/document.xml.rels', Buffer.from(rels, 'utf8'));
    }

    let tipos = this.zip.readAsText('[Content_Types].xml');
    if (!/Extension="png"/i.test(tipos)) {
      tipos = tipos.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
      this.poner('[Content_Types].xml', Buffer.from(tipos, 'utf8'));
    }
    return this.zip.toBuffer();
  }

  /** ¿Trae un oficio de firma? */
  tieneOficio(): boolean {
    return this.zip.readAsText('word/document.xml').includes(`w:name="${MARCA_OFICIO}"`);
  }

  /** Quita la hoja del oficio (y su imagen) y deja el resto del documento tal cual está hoy. */
  sinOficio(): Buffer {
    this.poner('word/document.xml', Buffer.from(quitarOficio(this.zip.readAsText('word/document.xml')), 'utf8'));
    const rels = this.zip.readAsText('word/_rels/document.xml.rels')
      .replace(new RegExp(`<Relationship [^>]*Id="${RID_FIRMA}"[^>]*/>`), '');
    this.poner('word/_rels/document.xml.rels', Buffer.from(rels, 'utf8'));
    if (this.zip.getEntry('word/media/nexus-firma.png')) this.zip.deleteFile('word/media/nexus-firma.png');
    return this.zip.toBuffer();
  }

  private poner(nombre: string, datos: Buffer) {
    if (this.zip.getEntry(nombre)) this.zip.updateFile(nombre, datos);
    else this.zip.addFile(nombre, datos);
  }
}
