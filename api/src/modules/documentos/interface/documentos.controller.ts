import { Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS, crearDocumentoSchema, listarDocumentosSchema } from '../../../../packages/domain/documentos.schema';
import { RegistrarDocumentoUseCase } from '../application/registrar-documento.use-case';
import { CargarVersionUseCase } from '../application/cargar-version.use-case';
import { ListarDocumentosUseCase } from '../application/listar-documentos.use-case';
import { ObtenerDescargaUseCase } from '../application/obtener-descarga.use-case';
import { ExportarDocumentosUseCase } from '../application/exportar-documentos.use-case';
import { AccionesDocumentoUseCase } from '../application/acciones-documento.use-case';
import { ExportarZipUseCase } from '../application/exportar-zip.use-case';
import { VerificarCargaUseCase } from '../application/verificar-carga.use-case';
import { z } from 'zod';
import { ZodPipe } from './zod.pipe';

const verificarCargaSchema = z.object({
  trabajadorId: z.string().uuid(),
  tipoDocumentoId: z.string().uuid(),
  hashes: z.array(z.string().regex(/^[0-9a-f]{32,64}$/i)).max(4).default([]),
  fechaEmision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fechaVencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const extenderSchema = z.object({
  base64: z.string().min(10).max(28_000_000),
  mime: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
  indefinido: z.boolean().default(false),
  nuevoVencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
import { enviarInline } from '../../../common/http/enviar-inline';

/**
 * Capa de entrega. No contiene lógica: valida, delega y traduce a HTTP.
 * Los errores se devuelven con forma RFC 7807 desde un filtro global.
 *
 * ORDEN DE LAS RUTAS: todo lo que sea un segmento fijo ('exportar') debe
 * declararse ANTES de ':id', o Nest lo tomará como un identificador.
 */
@Controller('v1/documentos')
@UseGuards(PermisosGuard)
export class DocumentosController {
  constructor(
    private readonly registrar: RegistrarDocumentoUseCase,
    private readonly cargarVersion: CargarVersionUseCase,
    private readonly listar: ListarDocumentosUseCase,
    private readonly descarga: ObtenerDescargaUseCase,
    private readonly exportar: ExportarDocumentosUseCase,
    private readonly acciones: AccionesDocumentoUseCase,
    private readonly zip: ExportarZipUseCase,
    private readonly verificarCarga: VerificarCargaUseCase,
  ) {}

  /** Listado con filtros, orden y paginación por cursor. */
  @Get()
  @Requiere(PERMISOS.DOC_VER)
  async index(@Query(new ZodPipe(listarDocumentosSchema)) filtro: any) {
    return this.listar.ejecutar(filtro);
  }

  /**
   * Informe del control documental en CSV, con los mismos filtros que la
   * pantalla. Va antes de ':id' a propósito (ver nota de arriba).
   */
  @Get('exportar')
  @Requiere(PERMISOS.DOC_VER)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="control-documental.csv"')
  async exportarCsv(@Query(new ZodPipe(listarDocumentosSchema)) filtro: any) {
    return this.exportar.ejecutar(filtro);
  }

  /**
   * Expediente completo en ZIP, con carpetas por trabajador y categoría.
   *
   * Se responde en streaming con @Res, saltándose el serializador de Nest: un
   * expediente de varios cientos de MB no cabe en una respuesta JSON ni debe
   * pasar por memoria. Va antes de ':id' como el resto de rutas fijas.
   */
  @Get('exportar-zip')
  @Requiere(PERMISOS.DOC_DESCARGAR)
  async exportarZip(
    @Res() res: Response,
    @Query('trabajadorId') trabajadorId?: string,
    @Query('instalacionId') instalacionId?: string,
  ) {
    const { stream, nombre } = await this.zip.ejecutar({ trabajadorId, instalacionId });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    stream.pipe(res);
  }

  /** Cantidad y peso del ZIP de expedientes, sin generarlo (para confirmar descargas masivas). */
  @Get('exportar-zip/resumen')
  @Requiere(PERMISOS.DOC_DESCARGAR)
  async resumenZip(@Query('trabajadorId') trabajadorId?: string, @Query('instalacionId') instalacionId?: string) {
    return this.zip.resumen({ trabajadorId, instalacionId });
  }

  /** Controles previos a subir (repetido, vencido, ya vigente): solo avisan, no bloquean. */
  @Post('verificar')
  @Requiere(PERMISOS.DOC_SUBIR)
  verificar(@Body(new ZodPipe(verificarCargaSchema)) dto: any) {
    return this.verificarCarga.ejecutar(dto);
  }

  /** Paso 1 de la carga: crea el registro y devuelve la URL de subida directa. */
  @Post()
  @Requiere(PERMISOS.DOC_SUBIR)
  async crear(
    @Body(new ZodPipe(crearDocumentoSchema)) dto: any,
    @Body('mime') mime: string,
    @Body('tamanoBytes') tamanoBytes?: number,
  ) {
    return this.registrar.ejecutar(dto, mime, tamanoBytes);
  }

  /** Detalle con versionado y comentarios reales. */
  @Get(':id')
  @Requiere(PERMISOS.DOC_VER)
  async detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.acciones.detalle(id);
  }

  @Get(':id/versiones')
  @Requiere(PERMISOS.DOC_VER)
  async versiones(@Param('id', ParseUUIDPipe) id: string) {
    const d = await this.acciones.detalle(id);
    return { versiones: d.versiones, versionActual: d.versionActual };
  }

  /**
   * Paso 1 de una versión nueva sobre un documento existente: firma la URL y
   * reserva una clave que no pisa la anterior.
   */
  @Post(':id/subida')
  @Requiere(PERMISOS.DOC_SUBIR)
  async subidaDeVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('mime') mime: string,
    @Body('tamanoBytes') tamanoBytes?: number,
  ) {
    return this.acciones.urlParaVersionNueva(id, mime, tamanoBytes);
  }

  /** Paso 2: el navegador confirma que S3 recibió el archivo. */
  @Post(':id/versiones')
  @Requiere(PERMISOS.DOC_SUBIR)
  async nuevaVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { clave: string; nuevoVencimiento?: string; nuevaEmision?: string; nota?: string },
  ) {
    const fecha = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s) : undefined);
    return this.cargarVersion.ejecutar(id, body.clave, {
      nuevoVencimiento: fecha(body.nuevoVencimiento),
      nuevaEmision: fecha(body.nuevaEmision),
      nota: body.nota,
    });
  }

  /** Contratos: agrega el anexo de extensión al final del archivo y corre el plazo (o lo deja indefinido). */
  @Post(':id/extender')
  @Requiere(PERMISOS.DOC_SUBIR)
  async extenderPlazo(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(extenderSchema)) b: z.infer<typeof extenderSchema>) {
    return this.cargarVersion.extender(id, { base64: b.base64, mime: b.mime }, {
      indefinido: b.indefinido, nuevoVencimiento: b.nuevoVencimiento ? new Date(b.nuevoVencimiento) : undefined,
    });
  }

  @Patch(':id/favorito')
  @Requiere(PERMISOS.DOC_SUBIR)
  async favorito(@Param('id', ParseUUIDPipe) id: string, @Body('favorito') favorito: boolean) {
    return this.acciones.marcarFavorito(id, !!favorito);
  }

  @Post(':id/comentarios')
  @Requiere(PERMISOS.DOC_SUBIR)
  async comentar(@Param('id', ParseUUIDPipe) id: string, @Body('texto') texto: string) {
    return this.acciones.comentar(id, texto ?? '');
  }

  /** Baja lógica: `deletedAt` + bitácora. Nunca borrado físico. */
  @Delete(':id')
  @Requiere(PERMISOS.DOC_ELIMINAR)
  async eliminar(@Param('id', ParseUUIDPipe) id: string) {
    return this.acciones.eliminar(id);
  }

  /** Vista previa dentro del navegador: bytes de la versión (por omisión, la vigente). */
  @Get(':id/contenido')
  @Requiere(PERMISOS.DOC_DESCARGAR)
  async contenido(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response, @Query('version') version?: string) {
    const c = await this.descarga.contenido(id, version ? Number(version) : undefined);
    enviarInline(res, c.buffer, c.mime, c.nombre);
  }

  /** URL firmada de 5 minutos para DESCARGAR. */
  @Get(':id/descarga')
  @Requiere(PERMISOS.DOC_DESCARGAR)
  async descargar(@Param('id', ParseUUIDPipe) id: string, @Query('version') version?: string) {
    return this.descarga.ejecutar(id, version ? Number(version) : undefined);
  }
}
