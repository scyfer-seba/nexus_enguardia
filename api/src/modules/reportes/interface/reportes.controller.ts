import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import { EjecutarReporteUseCase } from '../application/ejecutar-reporte.use-case';

/**
 * Reportes. El catálogo y los datos se sirven según la `DefinicionReporte`;
 * la exportación CSV neutraliza inyección de fórmulas y trata el RUT como texto.
 *
 * ORDEN DE RUTAS: 'catalogo' va antes de ':codigo'.
 */
@Controller('v1/reportes')
@UseGuards(PermisosGuard)
export class ReportesController {
  constructor(private readonly reportes: EjecutarReporteUseCase) {}

  @Get('catalogo')
  @Requiere(PERMISOS.REPORTE_VER)
  catalogo() {
    return this.reportes.catalogo();
  }

  @Get(':codigo')
  @Requiere(PERMISOS.REPORTE_VER)
  async datos(@Param('codigo') codigo: string, @Query() query: Record<string, string>) {
    return this.reportes.datos(codigo.toUpperCase(), limpiar(query));
  }

  @Get(':codigo/export.csv')
  @Requiere(PERMISOS.REPORTE_EXPORTAR)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="reporte.csv"')
  async exportar(@Param('codigo') codigo: string, @Query() query: Record<string, string>) {
    const { contenido } = await this.reportes.csv(codigo.toUpperCase(), limpiar(query));
    return contenido;
  }
}

/** Quita vacíos: los filtros ausentes no deben llegar como la cadena "undefined". */
const limpiar = (o: Record<string, string>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
