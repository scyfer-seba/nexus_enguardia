import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, Logger, NotFoundException, Param,
  ParseUUIDPipe, Patch, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import archiver from 'archiver';
import type { Response } from 'express';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { ALMACEN_SGI, type AlmacenSgi } from '../infrastructure/sgi.almacen';
import { enviarInline } from '../../../common/http/enviar-inline';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import {
  AREAS_SGI, ESTADOS_SGI as ESTADOS, PREFIJO_TIPO, adjuntarArchivoSgiSchema, crearDocumentoSgiSchema, crearProcesoSgiSchema, editarDocumentoSgiSchema, listarSgiSchema, transicionSuaveSgiSchema,
} from '../../../../packages/domain/sgi.schema';
import { ZodPipe } from '../../documentos/interface/zod.pipe';
import { CrearDocumentoSgiUseCase } from '../application/crear.use-case';
import { TransicionarUseCase } from '../application/transicionar.use-case';
import { ListarSgiUseCase } from '../application/listar.use-case';
import { ArchivoSgiUseCase } from '../application/archivo.use-case';
import { FirmarSgiUseCase } from '../application/firmar.use-case';
import { TRANSICIONES, nombreDeDescarga } from '../domain/documento-sgi';
import { DOCUMENTO_SGI_REPO, PROCESO_SGI_REPO, type DocumentoSgiRepositorio, type ProcesoSgiRepositorio } from '../domain/puertos';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESTADOS_SGI: readonly string[] = ESTADOS;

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
  private readonly log = new Logger(SgiController.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ALMACEN_SGI) private readonly almacen: AlmacenSgi,
    private readonly crear: CrearDocumentoSgiUseCase,
    private readonly transicionar: TransicionarUseCase,
    private readonly listar: ListarSgiUseCase,
    private readonly archivo: ArchivoSgiUseCase,
    private readonly firmar: FirmarSgiUseCase,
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
  async siguienteCorrelativo(@Query('procesoId', ParseUUIDPipe) procesoId: string) {
    return { correlativo: await this.repo.siguienteCorrelativo(procesoId) };
  }

  /**
   * Números elegibles para un tipo+área dentro de un sistema (cada sistema numera aparte): los libres entre (mínimo usado − 3) y
   * (máximo usado + 3). Con 001 y 004 usados: 002, 003, 005, 006, 007. Sin
   * ninguno usado: 001-003.
   */
  @Get('correlativos')
  @Requiere(PERMISOS.SGI_CREAR)
  async correlativos(@Query('tipo') tipo: string, @Query('area') area: string, @Query('procesoId', ParseUUIDPipe) procesoId: string) {
    const pref = PREFIJO_TIPO[tipo as keyof typeof PREFIJO_TIPO];
    if (!pref || !AREAS_SGI.some((a) => a[0] === area)) {
      throw new BadRequestException({ code: 'codigo_invalido', detail: 'Tipo o área inválidos.' });
    }
    const usados = (await this.repo.correlativosUsados(`${pref}-${area}-`, procesoId)).sort((a, b) => a - b);
    const desde = usados.length ? Math.max(1, usados[0] - 3) : 1;
    const hasta = Math.min(999, usados.length ? usados[usados.length - 1] + 3 : 3);
    const opciones: number[] = [];
    for (let n = desde; n <= hasta; n++) if (!usados.includes(n)) opciones.push(n);
    return { prefijo: `${pref}-${area}-`, usados, opciones };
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

  /**
   * ZIP con los archivos adjuntos de un sistema (`procesoId`), filtrado por `estado`
   * (EN_PROCESO por omisión). GET para no ensuciar la bitácora. Va antes de ':id'.
   */
  @Get('zip')
  @Requiere(PERMISOS.SGI_VER)
  async zip(@Query('procesoId') procesoId: string | undefined, @Query('estado') estado: string | undefined, @Res() res: Response) {
    if (procesoId && !UUID.test(procesoId)) throw new BadRequestException({ code: 'proceso_invalido', detail: 'Sistema inválido.' });
    if (estado && estado !== 'TODOS' && !ESTADOS_SGI.includes(estado)) {
      throw new BadRequestException({ code: 'estado_invalido', detail: 'Estado inválido.' });
    }
    const docs = await this.prisma.enTenant((tx) =>
      tx.documentoSgi.findMany({
        where: {
          objectKeyArchivo: { not: null },
          ...(procesoId ? { procesoId } : {}),
          ...(estado === 'TODOS' ? {} : { estado: estado ?? 'EN_PROCESO' }),
        },
        orderBy: { codigo: 'asc' },
        select: { codigo: true, titulo: true, objectKeyArchivo: true, nombreArchivo: true },
      }),
    );
    if (docs.length === 0) throw new NotFoundException({ code: 'sin_archivos', detail: 'No hay archivos para descargar con ese filtro.' });

    const zip = archiver('zip', { zlib: { level: 1 } });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="sgi-${(estado ?? 'EN_PROCESO').toLowerCase()}.zip"`);
    zip.pipe(res);
    const usados = new Set<string>();
    for (const d of docs) {
      // El nombre original se conserva; el código al frente evita choques y ordena.
      let nombre = nombreDeDescarga(d.codigo, d.titulo, d.nombreArchivo);
      if (usados.has(nombre)) nombre = nombre.replace(/(\.[^.]*)?$/, ` (${usados.size})$1`);
      usados.add(nombre);
      try {
        zip.append(await this.almacen.leer(d.objectKeyArchivo!), { name: nombre });
      } catch (e: any) {
        this.log.warn(`ZIP SGI: no se pudo leer ${d.objectKeyArchivo}: ${e?.message ?? e}`);
      }
    }
    await zip.finalize();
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
    return {
      ...fila,
      transiciones: TRANSICIONES[fila.estado as keyof typeof TRANSICIONES] ?? [],
      nombreDescarga: fila.tieneArchivo ? nombreDeDescarga(fila.codigo, fila.titulo, fila.nombreArchivo) : null,
      // El botón «Firmar» solo se ofrece a quien puede usarlo y cuando el documento está listo.
      puedeFirmar: fila.estado === 'PARA_FIRMA' && fila.tieneArchivo && (await this.firmar.puedeFirmar()),
      puedeQuitarFirma: fila.oficioNumero != null && (await this.firmar.puedeFirmar()),
    };
  }

  /** Deshace la firma: elimina la hoja del oficio y devuelve el documento a PARA FIRMA. */
  @Delete(':id/firma')
  @Requiere(PERMISOS.SGI_VER)
  async quitarFirma(@Param('id', ParseUUIDPipe) id: string) {
    return this.firmar.quitar(id);
  }

  /** Firma del Gerente General: agrega el oficio como última página y aprueba el documento. */
  @Post(':id/firmar')
  @Requiere(PERMISOS.SGI_VER)
  async firmarDocumento(@Param('id', ParseUUIDPipe) id: string) {
    return this.firmar.ejecutar(id);
  }

  @Post()
  @Requiere(PERMISOS.SGI_CREAR)
  async crearDocumento(@Body(new ZodPipe(crearDocumentoSgiSchema)) dto: any) {
    return this.crear.ejecutar(dto);
  }

  /** Transiciones sin firma (a EN_PROCESO / PARA_FIRMA). Aprobar va aparte. */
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

  /** Carga (o reemplaza) el archivo PDF/Word del documento. */
  @Post(':id/archivo')
  @Requiere(PERMISOS.SGI_CREAR)
  async subirArchivo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(adjuntarArchivoSgiSchema)) dto: any,
  ) {
    return this.archivo.adjuntar(id, dto);
  }

  @Patch(':id')
  @Requiere(PERMISOS.SGI_CREAR)
  async editar(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(editarDocumentoSgiSchema)) dto: any) {
    const r = await this.repo.editar(id, dto);
    if (r === 'inexistente') throw new NotFoundException({ code: 'documento_sgi_inexistente', detail: 'El documento no existe.' });
    if (r === 'duplicado') throw new ConflictException({ code: 'codigo_existente', detail: 'Ya existe un documento con ese código en este sistema.' });
    if (r === 'firmado') throw new ConflictException({ code: 'documento_firmado', detail: 'El documento está firmado: quita la firma antes de cambiar su código.' });
    return { id, ok: true, titulo: dto.titulo };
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
