import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Res,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { enviarInline } from '../../../common/http/enviar-inline';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import {
  adjuntarArchivoSgiSchema, crearDocumentoSgiSchema, crearProcesoSgiSchema, listarSgiSchema, transicionSuaveSgiSchema,
} from '../../../../packages/domain/sgi.schema';
import { ZodPipe } from '../../documentos/interface/zod.pipe';
import { CrearDocumentoSgiUseCase } from '../application/crear.use-case';
import { TransicionarUseCase } from '../application/transicionar.use-case';
import { ListarSgiUseCase } from '../application/listar.use-case';
import { ArchivoSgiUseCase } from '../application/archivo.use-case';
import { TRANSICIONES } from '../domain/documento-sgi';
import { DOCUMENTO_SGI_REPO, PROCESO_SGI_REPO, type DocumentoSgiRepositorio, type ProcesoSgiRepositorio } from '../domain/puertos';

/**
 * Capa de entrega del SGI. No contiene lógica: valida, delega y traduce a HTTP.
 * Aprobar, publicar y obsoletizar tienen endpoint propio para que cada uno
 * lleve su `@Requiere(...)` y no haya autorización condicional dentro del
 * método. El resto de transiciones —las que no comprometen la validez— van
 * por `/transicion`, restringidas por el esquema Zod a ese subconjunto.
 *
 * ORDEN DE RUTAS: los segmentos fijos ('procesos') van antes de ':id'.
 */
@Controller('v1/sgi')
@UseGuards(PermisosGuard)
export class SgiController {
  constructor(
    private readonly crear: CrearDocumentoSgiUseCase,
    private readonly transicionar: TransicionarUseCase,
    private readonly listar: ListarSgiUseCase,
    private readonly archivo: ArchivoSgiUseCase,
    @Inject(DOCUMENTO_SGI_REPO) private readonly repo: DocumentoSgiRepositorio,
    @Inject(PROCESO_SGI_REPO) private readonly procesos: ProcesoSgiRepositorio,
  ) {}

  /** FORMATOS es el sistema base: no se renombra ni se elimina. */
  private async noEsBase(id: string) {
    const p = await this.procesos.porId(id);
    if (p?.codigo === 'FORMATOS') {
      throw new ForbiddenException({ code: 'sistema_base', detail: 'FORMATOS es el sistema base y no se puede modificar.' });
    }
  }

  @Get('procesos')
  @Requiere(PERMISOS.SGI_VER)
  async listarProcesos() {
    return { procesos: await this.procesos.listar() };
  }

  @Post('procesos')
  @Requiere(PERMISOS.SGI_CREAR)
  async crearProceso(@Body(new ZodPipe(crearProcesoSgiSchema)) dto: any) {
    const existe = await this.procesos.porCodigo(dto.codigo);
    if (existe) {
      throw new ConflictException({ code: 'proceso_duplicado', detail: `Ya existe un proceso con el código ${dto.codigo}.` });
    }
    const id = randomUUID();
    await this.procesos.crear({ id, codigo: dto.codigo, nombre: dto.nombre });
    return { id, codigo: dto.codigo, nombre: dto.nombre };
  }

  /** Para mostrar el código completo antes de crear (la sucesión es única en todo el SGI). */
  @Get('siguiente-correlativo')
  @Requiere(PERMISOS.SGI_CREAR)
  async siguienteCorrelativo() {
    return { correlativo: await this.repo.siguienteCorrelativo() };
  }

  @Patch('procesos/:id')
  @Requiere(PERMISOS.SGI_CREAR)
  async renombrarProceso(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(crearProcesoSgiSchema.pick({ nombre: true }))) dto: any,
  ) {
    await this.noEsBase(id);
    if (!(await this.procesos.renombrar(id, dto.nombre))) {
      throw new NotFoundException({ code: 'proceso_inexistente', detail: 'Ese sistema no existe.' });
    }
    return { id, nombre: dto.nombre };
  }

  /** Solo si está vacío: los documentos llevan el código del sistema en el suyo. */
  @Delete('procesos/:id')
  @Requiere(PERMISOS.SGI_CREAR)
  async eliminarProceso(@Param('id', ParseUUIDPipe) id: string) {
    await this.noEsBase(id);
    const r = await this.procesos.eliminarSiVacio(id);
    if (r === 'inexistente') throw new NotFoundException({ code: 'proceso_inexistente', detail: 'Ese sistema no existe.' });
    if (r === 'con_documentos') {
      throw new ConflictException({ code: 'proceso_con_documentos', detail: 'No se puede eliminar: el sistema tiene documentos.' });
    }
    return { id, ok: true };
  }

  @Get()
  @Requiere(PERMISOS.SGI_VER)
  async index(@Query(new ZodPipe(listarSgiSchema)) filtro: any) {
    return this.listar.ejecutar(filtro);
  }

  @Get(':id')
  @Requiere(PERMISOS.SGI_VER)
  async detalle(@Param('id', ParseUUIDPipe) id: string) {
    const fila = await this.repo.detalle(id);
    if (!fila) throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    return { ...fila, transiciones: TRANSICIONES[fila.estado as keyof typeof TRANSICIONES] ?? [] };
  }

  @Post()
  @Requiere(PERMISOS.SGI_CREAR)
  async crearDocumento(@Body(new ZodPipe(crearDocumentoSgiSchema)) dto: any) {
    return this.crear.ejecutar(dto);
  }

  /** Transiciones sin firma (a EN_REVISION / BORRADOR / NO_CONFORME / PROXIMO_A_REVISION). */
  @Post(':id/transicion')
  @Requiere(PERMISOS.SGI_CREAR)
  async transicion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(transicionSuaveSgiSchema)) dto: any,
  ) {
    return this.transicionar.ejecutar(id, dto.destino);
  }

  @Post(':id/aprobar')
  @Requiere(PERMISOS.SGI_APROBAR)
  async aprobar(@Param('id', ParseUUIDPipe) id: string) {
    return this.transicionar.ejecutar(id, 'APROBADO');
  }

  @Post(':id/publicar')
  @Requiere(PERMISOS.SGI_PUBLICAR)
  async publicar(@Param('id', ParseUUIDPipe) id: string) {
    return this.transicionar.ejecutar(id, 'VIGENTE');
  }

  @Post(':id/obsoletizar')
  @Requiere(PERMISOS.SGI_OBSOLETIZAR)
  async obsoletizar(@Param('id', ParseUUIDPipe) id: string) {
    return this.transicionar.ejecutar(id, 'OBSOLETO');
  }

  /** Carga (o reemplaza) el archivo PDF/Word del documento. */
  @Post(':id/archivo')
  @Requiere(PERMISOS.SGI_CREAR)
  async subirArchivo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(adjuntarArchivoSgiSchema)) dto: any,
  ) {
    return this.archivo.adjuntar(id, dto);
  }

  @Delete(':id')
  @Requiere(PERMISOS.SGI_OBSOLETIZAR)
  async eliminarDocumento(@Param('id', ParseUUIDPipe) id: string) {
    return this.archivo.eliminar(id);
  }

  @Get(':id/archivo/contenido')
  @Requiere(PERMISOS.SGI_VER)
  async contenidoArchivo(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const c = await this.archivo.contenido(id);
    enviarInline(res, c.buffer, c.mime, c.nombre);
  }

  @Get(':id/archivo')
  @Requiere(PERMISOS.SGI_VER)
  async descargarArchivo(@Param('id', ParseUUIDPipe) id: string) {
    return this.archivo.descargar(id);
  }
}
