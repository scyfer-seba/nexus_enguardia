import { ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { DOCUMENTO_SGI_REPO, type DocumentoSgiRepositorio } from '../domain/puertos';
import { ALMACEN_SGI, type AlmacenSgi } from '../infrastructure/sgi.almacen';
import { DocxSgi } from '../infrastructure/firma-docx';
import { PdfSgi } from '../infrastructure/firma-pdf';
import { ESTAMPAS, XlsxSgi } from '../infrastructure/firma-xlsx';
import { construirOficio, contenidoOficio, dimensionesPng, numeroOficio, partesFechaChile, type DatosDocumento, type ParamsOficio } from '../domain/oficio';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_PDF = 'application/pdf';
/** Alto de la firma en la página: 3,5 cm (1 cm = 360.000 EMU); el ancho sale de su proporción. */
const ALTO_FIRMA_CM = 3.5;
const ALTO_FIRMA_EMU = ALTO_FIRMA_CM * 360_000;

/** Lo que vive en `tenants.config.firma`: quién firma, con qué imágenes y quién puede apretar «Firmar». */
export interface ConfigFirma {
  nombre: string;
  rut: string;
  cargo: string;
  empresa: string;
  /** PNG transparente de la firma CON su raya (la que lleva el oficio), base64. */
  base64: string;
  /** La firma sola, sin raya: la que se estampa en las casillas de aprobación de los Excel. */
  base64Sola?: string;
  /** Correos que pueden firmar además de los administradores. */
  firmantes?: string[];
}

const png = (b64: string) => {
  const datos = Buffer.from(b64, 'base64');
  return { png: datos, ...dimensionesPng(datos) };
};

/**
 * Firma de un documento del SGI por el Gerente General: agrega el oficio de
 * aprobación (con la fecha de hoy y un número correlativo) y lo pasa a APROBADO.
 * Word y PDF: como última página. Excel: como última hoja, y además se estampa
 * la firma en la casilla de aprobación del propio formato cuando la tiene.
 */
@Injectable()
export class FirmarSgiUseCase {
  private readonly log = new Logger(FirmarSgiUseCase.name);

  constructor(
    @Inject(DOCUMENTO_SGI_REPO) private readonly repo: DocumentoSgiRepositorio,
    @Inject(ALMACEN_SGI) private readonly almacen: AlmacenSgi,
    private readonly prisma: PrismaService,
  ) {}

  private async config(): Promise<ConfigFirma | null> {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const f = ((t?.config ?? {}) as any).firma;
    return f?.base64 && f?.nombre ? (f as ConfigFirma) : null;
  }

  /** Administrador, o un correo de la lista `firmantes` de la configuración. */
  async puedeFirmar(cfg?: ConfigFirma | null): Promise<boolean> {
    const { usuarioId, permisos } = contextoActual();
    const c = cfg ?? (await this.config());
    if (permisos.has(PERMISOS.ADM_CONFIG)) return !!c;
    if (!c?.firmantes?.length) return false;
    const u = await this.prisma.enTenant((tx) => tx.usuario.findFirst({ where: { id: usuarioId }, select: { email: true } }));
    return !!u && c.firmantes.some((e) => e.toLowerCase() === u.email.toLowerCase());
  }

  /**
   * Deshace una firma y devuelve el documento a PARA_FIRMA. Si existe la copia
   * previa a la firma (se borra cada vez que se sube un archivo nuevo, así que
   * nunca está desfasada) se restaura tal cual; si no, se quita solo la hoja o
   * página del oficio.
   */
  async quitar(id: string) {
    if (!(await this.puedeFirmar())) {
      throw new ForbiddenException({ code: 'firma_no_autorizada', detail: 'Tu usuario no está autorizado para quitar firmas.' });
    }
    const fila = await this.repo.detalle(id);
    if (!fila) throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    if (fila.oficioNumero == null) {
      throw new ConflictException({ code: 'sin_firma_que_quitar', detail: 'Este documento no está firmado.' });
    }
    const archivo = await this.repo.archivoDe(id);
    if (archivo) {
      const copia = `${archivo.objectKey}.sin-firma`;
      const previa = await this.almacen.leer(copia).catch(() => null);
      if (previa) {
        await this.almacen.guardar(archivo.objectKey, previa, archivo.mime);
      } else {
        const actual = await this.almacen.leer(archivo.objectKey);
        let limpio: Buffer | null = null;
        if (archivo.mime === MIME_DOCX) { const d = new DocxSgi(actual); if (d.tieneOficio()) limpio = d.sinOficio(); }
        else if (archivo.mime === MIME_XLSX) { const d = new XlsxSgi(actual); if (d.tieneOficio()) limpio = d.sinOficio(); }
        else if (archivo.mime === MIME_PDF) { const d = await PdfSgi.abrir(actual); if (d.tieneOficio()) limpio = await d.sinOficio(); }
        if (limpio) await this.almacen.guardar(archivo.objectKey, limpio, archivo.mime);
      }
      await this.almacen.eliminar(copia).catch(() => {});
    }
    await this.repo.revertirFirma(id);
    return { id, estado: 'PARA_FIRMA', oficioLiberado: numeroOficio(fila.oficioNumero, fila.oficioAnio!) };
  }

  async ejecutar(id: string) {
    const { usuarioId } = contextoActual();
    const cfg = await this.config();
    if (!cfg) {
      throw new ConflictException({ code: 'sin_firma', detail: 'No hay una firma configurada para esta empresa.' });
    }
    if (!(await this.puedeFirmar(cfg))) {
      throw new ForbiddenException({ code: 'firma_no_autorizada', detail: 'Tu usuario no está autorizado para firmar documentos.' });
    }

    const doc = await this.repo.porId(id);
    if (!doc) throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    if (doc.estado !== 'PARA_FIRMA') {
      throw new ConflictException({ code: 'estado_no_firmable', detail: 'Solo se puede firmar un documento en estado PARA FIRMA.' });
    }
    const archivo = await this.repo.archivoDe(id);
    if (!archivo) throw new ConflictException({ code: 'sin_archivo', detail: 'El documento no tiene archivo para firmar.' });
    if (![MIME_DOCX, MIME_XLSX, MIME_PDF].includes(archivo.mime)) {
      throw new UnprocessableEntityException({ code: 'formato_no_firmable', detail: 'Solo se pueden firmar documentos Word (.docx), Excel (.xlsx) o PDF.' });
    }

    const clave = archivo.objectKey;
    const original = await this.almacen.leer(clave);
    const hoy = new Date();
    const anio = partesFechaChile(hoy).anio;
    const numero = await this.repo.siguienteOficio(anio);
    const conRaya = png(cfg.base64);
    const sola = cfg.base64Sola ? png(cfg.base64Sola) : conRaya;
    const firmante = { nombre: cfg.nombre, rut: cfg.rut, cargo: cfg.cargo, empresa: cfg.empresa };

    // Lo que el propio documento dice de sí mismo manda; lo que no traiga se completa con lo registrado en la plataforma.
    const params = (d: DatosDocumento): ParamsOficio => ({
      numero, fecha: hoy, tipo: doc.tipo, codigo: d.codigo ?? doc.codigo, nombre: d.nombre ?? doc.titulo, revision: d.revision ?? '01',
      firmante, imagen: { cx: Math.round((ALTO_FIRMA_EMU * conRaya.ancho) / conRaya.alto), cy: ALTO_FIRMA_EMU },
    });

    let nuevo: Buffer;
    try {
      if (archivo.mime === MIME_DOCX) {
        const d = new DocxSgi(original);
        nuevo = d.conOficio(construirOficio(params(d.datos())), conRaya.png);
      } else if (archivo.mime === MIME_PDF) {
        const d = await PdfSgi.abrir(original);
        const p = params(await d.datos());
        nuevo = await d.conOficio(contenidoOficio(p), conRaya.png, { ancho: (ALTO_FIRMA_CM * conRaya.ancho) / conRaya.alto, alto: ALTO_FIRMA_CM });
      } else {
        // Excel: el código y el nombre son los de la plataforma; solo la revisión se lee del libro si la declara.
        const d = new XlsxSgi(original);
        const p = params({ ...d.datos(), codigo: doc.codigo, nombre: doc.titulo });
        const { dia, mes, anio: a } = partesFechaChile(hoy);
        const fechaCorta = `${String(dia).padStart(2, '0')}-${String(mes).padStart(2, '0')}-${a}`;
        nuevo = d.conOficio(contenidoOficio(p), conRaya, sola, ESTAMPAS[doc.codigo] ?? [], fechaCorta);
      }
    } catch (e: any) {
      throw new UnprocessableEntityException({ code: 'documento_invalido', detail: e.message ?? 'No se pudo leer el archivo para firmarlo.' });
    }

    // Copia del archivo sin firmar por si hay que volver atrás; si la base falla, se restaura el original.
    await this.almacen.guardar(`${clave}.sin-firma`, original, archivo.mime);
    await this.almacen.guardar(clave, nuevo, archivo.mime);
    try {
      doc.transicionar('APROBADO', usuarioId, hoy, true);
      await this.repo.registrarFirma(doc, { numero, anio, firmadoPorId: usuarioId });
    } catch (e) {
      await this.almacen.guardar(clave, original, archivo.mime).catch((x) => this.log.error(`No se pudo restaurar ${clave}: ${x?.message ?? x}`));
      throw e;
    }
    return { id, estado: doc.estado, oficio: numeroOficio(numero, anio), codigo: doc.codigo };
  }
}
