import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS, actualizarPronexoSchema, crearPronexoSchema, listarPronexoSchema } from '../../../../packages/domain/documentos.schema';
import { contextoActual } from '../../../common/tenant/contexto';
import { ListarPronexoUseCase } from '../application/listar-pronexo.use-case';
import { ResumenPronexoUseCase } from '../application/resumen-pronexo.use-case';
import { CrearPronexoUseCase } from '../application/crear-pronexo.use-case';
import { ActualizarPronexoUseCase } from '../application/actualizar-pronexo.use-case';
import { EliminarPronexoUseCase } from '../application/eliminar-pronexo.use-case';
import { ExportarPronexoUseCase } from '../application/exportar-pronexo.use-case';
import { ZodPipe } from '../../documentos/interface/zod.pipe';

/**
 * ORDEN DE LAS RUTAS: los segmentos fijos ('resumen', 'exportar') van antes
 * de ':id', igual que en documentos.controller.ts.
 */
@Controller('v1/pronexo')
@UseGuards(PermisosGuard)
export class PronexoController {
  constructor(
    private readonly listar: ListarPronexoUseCase,
    private readonly resumen: ResumenPronexoUseCase,
    private readonly crear: CrearPronexoUseCase,
    private readonly actualizar: ActualizarPronexoUseCase,
    private readonly eliminar: EliminarPronexoUseCase,
    private readonly exportar: ExportarPronexoUseCase,
  ) {}

  @Get()
  @Requiere(PERMISOS.PRONEXO_VER)
  async index(@Query(new ZodPipe(listarPronexoSchema)) filtro: any) {
    return { filas: await this.listar.ejecutar(filtro) };
  }

  @Get('resumen')
  @Requiere(PERMISOS.PRONEXO_VER)
  async resumenEjecutivo() {
    return this.resumen.ejecutar();
  }

  /**
   * Se responde con @Res(), saltando el serializador JSON de Nest: un Buffer
   * devuelto normalmente termina serializado como texto, no como binario.
   */
  @Get('exportar')
  @Requiere(PERMISOS.PRONEXO_EXPORTAR)
  async exportarXlsx(@Res() res: Response) {
    const buffer = await this.exportar.ejecutar();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="reporte-pronexo.xlsx"');
    res.send(Buffer.from(buffer));
  }

  @Post()
  @Requiere(PERMISOS.PRONEXO_EDITAR)
  async crearItem(@Body(new ZodPipe(crearPronexoSchema)) dto: any) {
    const { usuarioId } = contextoActual();
    return this.crear.ejecutar(dto, usuarioId);
  }

  @Patch(':id')
  @Requiere(PERMISOS.PRONEXO_EDITAR)
  async actualizarEstado(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(actualizarPronexoSchema)) dto: any) {
    await this.actualizar.ejecutar(id, dto);
    return { ok: true };
  }

  @Delete(':id')
  @Requiere(PERMISOS.PRONEXO_EDITAR)
  async eliminarItem(@Param('id', ParseUUIDPipe) id: string) {
    await this.eliminar.ejecutar(id);
    return { ok: true };
  }
}
