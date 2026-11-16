import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Logger, NotFoundException, Param,
  ParseUUIDPipe, Post, Res, UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import { ZodPipe } from '../../documentos/interface/zod.pipe';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import { AlmacenEnvios } from '../infrastructure/envios.almacen';

const TOPE_BYTES = 100 * 1024 * 1024;

const crearEnvioSchema = z.object({
  nombre: z.string().trim().min(1).max(200),
  mime: z.string().trim().max(120).default('application/octet-stream'),
  tamanoBytes: z.number().int().min(1).max(TOPE_BYTES),
  destinatarioId: z.string().uuid(),
});

interface Fila { id: string; remitenteId: string; destinatarioId: string; nombre: string; tamanoBytes: bigint; objectKey: string; confirmado: boolean }

/**
 * «Cargar información»: un usuario deja un archivo (hasta 100 MB, cualquier tipo) para OTRO usuario.
 * Solo el destinatario lo descarga, y al terminar la descarga el archivo y su registro se borran:
 * no queda copia (el respaldo diario excluye `envios/`). Sin reglas de dominio → directo a Prisma,
 * con SQL porque la tabla no tiene modelo (ver `sql/07-envios.sql`).
 */
@Controller('v1/envios')
@UseGuards(PermisosGuard)
export class EnviosController {
  private readonly log = new Logger('Envios');
  constructor(private readonly prisma: PrismaService, private readonly almacen: AlmacenEnvios) {}

  /** Usuarios activos a quienes se puede enviar (todos menos uno mismo). */
  @Get('destinatarios')
  @Requiere(PERMISOS.ENVIO_USAR)
  destinatarios() {
    const { tenantId, usuarioId } = contextoActual();
    // `usuarios` no tiene RLS (el login la lee sin tenant): el filtro por empresa va explícito.
    return this.prisma.enTenant((tx) => tx.$queryRaw`
      SELECT u.id, u.nombre, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u."rolId"
       WHERE u."tenantId" = ${tenantId}::uuid AND u.activo AND u."deletedAt" IS NULL AND u.id <> ${usuarioId}::uuid ORDER BY u.nombre`);
  }

  @Get()
  @Requiere(PERMISOS.ENVIO_USAR)
  async listar() {
    const { usuarioId } = contextoActual();
    const filas = await this.prisma.enTenant((tx) => tx.$queryRaw<any[]>`
      SELECT e.id, e.nombre, e."tamanoBytes"::float8 AS "tamanoBytes", e."createdAt",
             (e."remitenteId" = ${usuarioId}::uuid) AS enviado, ur.nombre AS remitente, ud.nombre AS destinatario
        FROM envios e JOIN usuarios ur ON ur.id = e."remitenteId" JOIN usuarios ud ON ud.id = e."destinatarioId"
       WHERE e.confirmado AND (e."remitenteId" = ${usuarioId}::uuid OR e."destinatarioId" = ${usuarioId}::uuid)
       ORDER BY e."createdAt" DESC`);
    return { recibidos: filas.filter((f) => !f.enviado), enviados: filas.filter((f) => f.enviado) };
  }

  /** Paso 1: reserva el envío y entrega la URL firmada de subida (el archivo no pasa por la API). */
  @Post()
  @Requiere(PERMISOS.ENVIO_USAR)
  async crear(@Body(new ZodPipe(crearEnvioSchema)) dto: z.infer<typeof crearEnvioSchema>) {
    const { tenantId, usuarioId } = contextoActual();
    if (dto.destinatarioId === usuarioId) {
      throw new BadRequestException({ code: 'destinatario_invalido', detail: 'Elige a otra persona como destinatario.' });
    }
    const id = randomUUID();
    const clave = `envios/${tenantId}/${id}`;
    await this.prisma.enTenant(async (tx) => {
      const [dest] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM usuarios WHERE id = ${dto.destinatarioId}::uuid AND "tenantId" = ${tenantId}::uuid AND activo AND "deletedAt" IS NULL`;
      if (!dest) throw new BadRequestException({ code: 'destinatario_invalido', detail: 'Ese destinatario no existe.' });
      await tx.$executeRaw`INSERT INTO envios (id, "tenantId", "remitenteId", "destinatarioId", nombre, mime, "tamanoBytes", "objectKey")
        VALUES (${id}::uuid, ${tenantId}::uuid, ${usuarioId}::uuid, ${dto.destinatarioId}::uuid, ${dto.nombre}, ${dto.mime}, ${dto.tamanoBytes}, ${clave})`;
    });
    return { id, subida: { url: await this.almacen.urlDeSubida(clave, dto.mime, dto.tamanoBytes) } };
  }

  /** Paso 3: comprueba que el archivo llegó completo y lo deja visible para el destinatario. */
  @Post(':id/confirmar')
  @Requiere(PERMISOS.ENVIO_USAR)
  async confirmar(@Param('id', ParseUUIDPipe) id: string) {
    const { usuarioId } = contextoActual();
    const e = await this.propio(id, 'remitenteId', usuarioId);
    const real = await this.almacen.tamano(e.objectKey);
    if (real === null || real !== Number(e.tamanoBytes)) {
      await this.borrar(e);
      throw new BadRequestException({ code: 'subida_incompleta', detail: 'El archivo no se subió completo. Inténtalo de nuevo.' });
    }
    await this.prisma.enTenant((tx) => tx.$executeRaw`UPDATE envios SET confirmado = true WHERE id = ${id}::uuid`);
    return { id, ok: true };
  }

  /** Solo el destinatario. Se entrega en streaming y, si la descarga termina completa, se borra todo. */
  @Get(':id/descargar')
  @Requiere(PERMISOS.ENVIO_USAR)
  async descargar(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { tenantId, usuarioId } = contextoActual();
    const e = await this.propio(id, 'destinatarioId', usuarioId, true);
    const cuerpo = await this.almacen.leer(e.objectKey);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(e.tamanoBytes));
    res.setHeader('Content-Disposition',
      `attachment; filename="${e.nombre.replace(/[^\w.\- ]/g, '_').slice(0, 160)}"; filename*=UTF-8''${encodeURIComponent(e.nombre)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.on('close', () => {
      if (!res.writableFinished) return; // descarga cortada: el archivo se conserva para reintentar
      this.borrar(e, tenantId, usuarioId).catch((err) => this.log.error(`No se pudo borrar el envío ${id}: ${err?.message ?? err}`));
    });
    cuerpo.pipe(res);
  }

  /** El remitente lo retira o el destinatario lo descarta, sin descargar. */
  @Delete(':id')
  @Requiere(PERMISOS.ENVIO_USAR)
  async eliminar(@Param('id', ParseUUIDPipe) id: string) {
    const { usuarioId } = contextoActual();
    const [e] = await this.prisma.enTenant((tx) => tx.$queryRaw<Fila[]>`SELECT * FROM envios WHERE id = ${id}::uuid`);
    if (!e) throw new NotFoundException({ code: 'envio_inexistente', detail: 'Ese archivo ya no existe.' });
    if (e.remitenteId !== usuarioId && e.destinatarioId !== usuarioId) throw new ForbiddenException({ code: 'sin_acceso', detail: 'No tienes acceso a este archivo.' });
    await this.borrar(e);
    return { id, ok: true };
  }

  private async propio(id: string, campo: 'remitenteId' | 'destinatarioId', usuarioId: string, soloConfirmado = false) {
    const [e] = await this.prisma.enTenant((tx) => tx.$queryRaw<Fila[]>`SELECT * FROM envios WHERE id = ${id}::uuid`);
    // Mismo mensaje para «no existe» y «no es tuyo»: no se revela que el archivo existe.
    if (!e || e[campo] !== usuarioId || (soloConfirmado && !e.confirmado)) {
      throw new NotFoundException({ code: 'envio_inexistente', detail: 'Ese archivo no existe o ya fue descargado.' });
    }
    return e;
  }

  private async borrar(e: Fila, tenantId?: string, usuarioId?: string) {
    await this.almacen.eliminar(e.objectKey);
    await this.prisma.enTenant(async (tx) => {
      await tx.$executeRaw`DELETE FROM envios WHERE id = ${e.id}::uuid`;
      if (tenantId) {
        // La descarga es un GET (no la registra el interceptor de auditoría): se deja constancia aquí.
        await tx.$executeRaw`INSERT INTO bitacora (id, "tenantId", "usuarioId", accion, entidad, "datosDespues")
          VALUES (gen_random_uuid(), ${tenantId}::uuid, ${usuarioId}::uuid, 'DESCARGA de archivo enviado (eliminado)', 'envios', ${JSON.stringify({ nombre: e.nombre })}::jsonb)`;
      }
    }, tenantId);
  }
}
