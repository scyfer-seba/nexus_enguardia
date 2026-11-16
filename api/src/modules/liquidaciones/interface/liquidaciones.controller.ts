import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, Logger, NotFoundException, Param,
  ParseUUIDPipe, Patch, Post, Put, Query, Res, UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import archiver from 'archiver';
import type { Response } from 'express';
import { enviarInline } from '../../../common/http/enviar-inline';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import { crearLoteLiquidacionSchema, subirArchivoLiquidacionSchema } from '../../../../packages/domain/liquidaciones.schema';
import { ZodPipe } from '../../documentos/interface/zod.pipe';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { ALMACEN_LIQUIDACION, type AlmacenLiquidacion } from '../infrastructure/liquidaciones.almacen';

/**
 * Liquidaciones de sueldo, independiente del expediente de personal: un
 * "lote" (p.ej. LIQUIDACIONES ABRIL 2026) contiene archivos sueltos, sin
 * asignar a un trabajador. Sin reglas de dominio más allá de "nombre único" y
 * "no se borra un lote con archivos dentro", así que va directo contra
 * `PrismaService` (mismo criterio que `organizacion.controller.ts`), sin
 * capa `application/` de por medio.
 */
@Controller('v1/liquidaciones')
@UseGuards(PermisosGuard)
export class LiquidacionesController {
  private readonly log = new Logger('Liquidaciones');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ALMACEN_LIQUIDACION) private readonly almacen: AlmacenLiquidacion,
  ) {}

  @Get()
  @Requiere(PERMISOS.LIQ_VER)
  async listar() {
    return this.prisma.enTenant(async (tx) => {
      const lotes = await tx.loteLiquidacion.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { archivos: true } } },
      });
      return {
        lotes: lotes.map((l) => ({
          id: l.id, nombre: l.nombre, createdAt: l.createdAt, cantidadArchivos: l._count.archivos,
        })),
      };
    });
  }

  @Post()
  @Requiere(PERMISOS.LIQ_CREAR)
  async crear(@Body(new ZodPipe(crearLoteLiquidacionSchema)) dto: any) {
    const { tenantId, usuarioId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      const lote = await tx.loteLiquidacion
        .create({ data: { tenantId, nombre: dto.nombre, creadoPorId: usuarioId } })
        .catch(duplicado(dto.nombre));
      return { id: lote.id, nombre: lote.nombre, createdAt: lote.createdAt, cantidadArchivos: 0 };
    });
  }

  @Patch(':id')
  @Requiere(PERMISOS.LIQ_CREAR)
  async renombrar(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(crearLoteLiquidacionSchema)) dto: any) {
    return this.prisma.enTenant(async (tx) => {
      const r = await tx.loteLiquidacion
        .updateMany({ where: { id, deletedAt: null }, data: { nombre: dto.nombre } })
        .catch(duplicado(dto.nombre));
      if (!r.count) throw new NotFoundException({ code: 'lote_inexistente', detail: 'Ese lote no existe.' });
      return { id, nombre: dto.nombre };
    });
  }

  @Get(':id')
  @Requiere(PERMISOS.LIQ_VER)
  async detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const lote = await tx.loteLiquidacion.findFirst({
        where: { id, deletedAt: null },
        include: { archivos: { orderBy: { createdAt: 'desc' } } },
      });
      if (!lote) throw new NotFoundException({ code: 'lote_inexistente', detail: 'Ese lote no existe.' });
      return {
        id: lote.id,
        nombre: lote.nombre,
        createdAt: lote.createdAt,
        archivos: lote.archivos.map((a) => ({
          id: a.id, nombreArchivo: a.nombreArchivo, mimeArchivo: a.mimeArchivo,
          pesoBytes: a.pesoBytes, createdAt: a.createdAt,
        })),
      };
    });
  }

  /**
   * ZIP del lote completo, o solo de `?ids=a,b,c`. GET (no POST) para no
   * ensuciar la bitácora con un "creó" por cada descarga. Mismo streaming
   * con `archiver` que el expediente de `documentos`.
   */
  @Get(':id/zip')
  @Requiere(PERMISOS.LIQ_VER)
  async zip(@Param('id', ParseUUIDPipe) id: string, @Query('ids') idsCsv: string | undefined, @Res() res: Response) {
    // ponytail: ids en la URL, tope 200 (~7 KB). Un lote mensual real ronda los 130; el lote completo va sin ids.
    const ids = idsCsv ? idsCsv.split(',').filter(Boolean) : undefined;
    if (ids && (ids.length > 200 || ids.some((x) => !UUID.test(x)))) {
      throw new BadRequestException({ code: 'seleccion_invalida', detail: 'Selección inválida (máximo 200 archivos).' });
    }

    const lote = await this.prisma.enTenant((tx) =>
      tx.loteLiquidacion.findFirst({
        where: { id, deletedAt: null },
        include: { archivos: { where: ids ? { id: { in: ids } } : {}, orderBy: { nombreArchivo: 'asc' } } },
      }),
    );
    if (!lote) throw new NotFoundException({ code: 'lote_inexistente', detail: 'Ese lote no existe.' });
    if (lote.archivos.length === 0) {
      throw new NotFoundException({ code: 'sin_archivos', detail: 'No hay archivos para descargar.' });
    }

    const zip = archiver('zip', { zlib: { level: 1 } }); // PDF/JPG ya vienen comprimidos
    res.setHeader('Content-Type', 'application/zip');
    // Cabecera solo ASCII (Node rechaza ciertos caracteres); el navegador usa el nombre real del lote.
    res.setHeader('Content-Disposition', `attachment; filename="${lote.nombre.replace(/[^\w.\- ]/g, '_')}.zip"`);
    zip.pipe(res);

    const usados = new Map<string, number>();
    for (const a of lote.archivos) {
      // Dos archivos con el mismo nombre se pisarían al descomprimir.
      const n = (usados.get(a.nombreArchivo) ?? 0) + 1;
      usados.set(a.nombreArchivo, n);
      const nombre = n === 1 ? a.nombreArchivo : a.nombreArchivo.replace(/(\.[^.]*)?$/, ` (${n})$1`);
      try {
        zip.append(await this.almacen.leer(a.objectKey), { name: sanear(nombre) });
      } catch (e: any) {
        this.log.warn(`ZIP ${lote.id}: no se pudo leer ${a.objectKey}: ${e?.message ?? e}`);
      }
    }
    await zip.finalize();
  }

  @Delete(':id')
  @Requiere(PERMISOS.LIQ_ELIMINAR)
  async eliminar(@Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.enTenant(async (tx) => {
      const lote = await tx.loteLiquidacion.findFirst({
        where: { id, deletedAt: null },
        include: { _count: { select: { archivos: true } } },
      });
      if (!lote) throw new NotFoundException({ code: 'lote_inexistente', detail: 'Ese lote no existe.' });
      if (lote._count.archivos > 0) {
        throw new ConflictException({
          code: 'lote_en_uso',
          detail: `No se puede eliminar: tiene ${lote._count.archivos} archivo(s). Elimínalos primero.`,
        });
      }
      await tx.loteLiquidacion.update({ where: { id }, data: { deletedAt: new Date() } });
      return { id, ok: true };
    });
  }

  /** Carga masiva: el navegador llama esto una vez por archivo seleccionado. */
  @Post(':id/archivos')
  @Requiere(PERMISOS.LIQ_CREAR)
  async subirArchivo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(subirArchivoLiquidacionSchema)) dto: any,
  ) {
    const { tenantId, usuarioId } = contextoActual();
    return this.prisma.enTenant(async (tx) => {
      const lote = await tx.loteLiquidacion.findFirst({ where: { id, deletedAt: null } });
      if (!lote) throw new NotFoundException({ code: 'lote_inexistente', detail: 'Ese lote no existe.' });

      const contenido = Buffer.from(dto.base64, 'base64');
      const archivoId = randomUUID();
      const clave = `${tenantId}/liquidaciones/${id}/${archivoId}`;
      await this.almacen.guardar(clave, contenido, dto.mime);
      const archivo = await tx.archivoLiquidacion.create({
        data: {
          id: archivoId, tenantId, loteId: id, nombreArchivo: dto.nombre, mimeArchivo: dto.mime,
          pesoBytes: contenido.length, objectKey: clave, subidoPorId: usuarioId,
        },
      });
      return { id: archivo.id, nombreArchivo: archivo.nombreArchivo, pesoBytes: archivo.pesoBytes };
    });
  }

  /** Reemplaza el contenido de un archivo (misma casilla, otro archivo). */
  @Put(':id/archivos/:archivoId')
  @Requiere(PERMISOS.LIQ_CREAR)
  async reemplazarArchivo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('archivoId', ParseUUIDPipe) archivoId: string,
    @Body(new ZodPipe(subirArchivoLiquidacionSchema)) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const archivo = await tx.archivoLiquidacion.findFirst({ where: { id: archivoId, loteId: id } });
      if (!archivo) throw new NotFoundException({ code: 'archivo_inexistente', detail: 'Ese archivo no existe.' });
      const contenido = Buffer.from(dto.base64, 'base64');
      await this.almacen.guardar(archivo.objectKey, contenido, dto.mime);
      await tx.archivoLiquidacion.update({
        where: { id: archivoId },
        data: { nombreArchivo: dto.nombre, mimeArchivo: dto.mime, pesoBytes: contenido.length },
      });
      return { id: archivoId, nombreArchivo: dto.nombre, pesoBytes: contenido.length };
    });
  }

  @Patch(':id/archivos/:archivoId')
  @Requiere(PERMISOS.LIQ_CREAR)
  async renombrarArchivo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('archivoId', ParseUUIDPipe) archivoId: string,
    @Body(new ZodPipe(subirArchivoLiquidacionSchema.pick({ nombre: true }))) dto: any,
  ) {
    return this.prisma.enTenant(async (tx) => {
      const r = await tx.archivoLiquidacion.updateMany({ where: { id: archivoId, loteId: id }, data: { nombreArchivo: dto.nombre } });
      if (!r.count) throw new NotFoundException({ code: 'archivo_inexistente', detail: 'Ese archivo no existe.' });
      return { id: archivoId, nombre: dto.nombre };
    });
  }

  /** Pasa archivos de este lote a otro (el contenido no se mueve, solo la pertenencia). */
  @Post(':id/archivos/mover')
  @Requiere(PERMISOS.LIQ_CREAR)
  async moverArchivos(@Param('id', ParseUUIDPipe) id: string, @Body() body: { ids?: string[]; destinoId?: string }) {
    const { ids, destinoId } = body ?? {};
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some((x) => !UUID.test(x)) || !destinoId || !UUID.test(destinoId) || destinoId === id) {
      throw new BadRequestException({ code: 'datos_invalidos', detail: 'Indica los archivos y otro lote de destino.' });
    }
    return this.prisma.enTenant(async (tx) => {
      if (!(await tx.loteLiquidacion.findFirst({ where: { id: destinoId, deletedAt: null }, select: { id: true } }))) {
        throw new NotFoundException({ code: 'lote_inexistente', detail: 'El lote de destino no existe.' });
      }
      const r = await tx.archivoLiquidacion.updateMany({ where: { loteId: id, id: { in: ids } }, data: { loteId: destinoId } });
      return { movidos: r.count };
    });
  }

  @Get(':id/archivos/:archivoId')
  @Requiere(PERMISOS.LIQ_VER)
  async descargarArchivo(@Param('id', ParseUUIDPipe) id: string, @Param('archivoId', ParseUUIDPipe) archivoId: string) {
    return this.prisma.enTenant(async (tx) => {
      const archivo = await tx.archivoLiquidacion.findFirst({ where: { id: archivoId, loteId: id } });
      if (!archivo) throw new NotFoundException({ code: 'archivo_inexistente', detail: 'Ese archivo no existe.' });
      return { url: await this.almacen.urlDeDescarga(archivo.objectKey, archivo.nombreArchivo) };
    });
  }

  @Get(':id/archivos/:archivoId/contenido')
  @Requiere(PERMISOS.LIQ_VER)
  async contenidoArchivo(@Param('id', ParseUUIDPipe) id: string, @Param('archivoId', ParseUUIDPipe) archivoId: string, @Res() res: Response) {
    const archivo = await this.prisma.enTenant((tx) => tx.archivoLiquidacion.findFirst({ where: { id: archivoId, loteId: id } }));
    if (!archivo) throw new NotFoundException({ code: 'archivo_inexistente', detail: 'Ese archivo no existe.' });
    enviarInline(res, await this.almacen.leer(archivo.objectKey), archivo.mimeArchivo, archivo.nombreArchivo);
  }

  /** Borrado múltiple dentro de un lote: `ids` (selección) o `todos: true` (vaciar el lote). */
  @Post(':id/archivos/eliminar')
  @Requiere(PERMISOS.LIQ_ELIMINAR)
  async eliminarVarios(@Param('id', ParseUUIDPipe) id: string, @Body() body: { ids?: string[]; todos?: boolean }) {
    const ids = body?.todos ? undefined : body?.ids;
    if (!body?.todos && (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some((x) => !UUID.test(x)))) {
      throw new BadRequestException({ code: 'ids_invalidos', detail: 'Indica entre 1 y 500 archivos, o todos el lote.' });
    }
    return this.prisma.enTenant(async (tx) => {
      const archivos = await tx.archivoLiquidacion.findMany({
        where: { loteId: id, ...(ids ? { id: { in: ids } } : {}) },
        select: { id: true, objectKey: true },
      });
      await tx.archivoLiquidacion.deleteMany({ where: { id: { in: archivos.map((a) => a.id) } } });
      for (const a of archivos) await this.almacen.eliminar(a.objectKey).catch(() => {});
      return { eliminados: archivos.length };
    });
  }

  @Delete(':id/archivos/:archivoId')
  @Requiere(PERMISOS.LIQ_ELIMINAR)
  async eliminarArchivo(@Param('id', ParseUUIDPipe) id: string, @Param('archivoId', ParseUUIDPipe) archivoId: string) {
    return this.prisma.enTenant(async (tx) => {
      const archivo = await tx.archivoLiquidacion.findFirst({ where: { id: archivoId, loteId: id } });
      if (!archivo) throw new NotFoundException({ code: 'archivo_inexistente', detail: 'Ese archivo no existe.' });
      await tx.archivoLiquidacion.delete({ where: { id: archivoId } });
      await this.almacen.eliminar(archivo.objectKey).catch(() => {});
      return { id: archivoId, ok: true };
    });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nombre apto para dentro del ZIP: sin barras (crearían subcarpetas) ni lo que Windows rechaza. */
const sanear = (s: string) => s.replace(/[/\:*?"<>|]/g, '-').trim().slice(0, 150) || 'archivo';

/**
 * El nombre es único entre lotes activos por un índice parcial en la base
 * (ver prisma/sql/03-liquidaciones.sql). Es la única fuente de verdad: también
 * ataja la carrera de dos pestañas/doble clic, que un chequeo previo no ve.
 */
const duplicado = (nombre: string) => (e: unknown): never => {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    throw new ConflictException({ code: 'lote_duplicado', detail: `Ya existe un lote con el nombre "${nombre}".` });
  }
  throw e;
};
