import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import { crearAuditoriaSchema, crearProcesoSgiSchema, fijarRequisitoSchema, listarAuditoriasSchema } from '../../../../packages/domain/auditorias.schema';
import { ZodPipe } from '../../documentos/interface/zod.pipe';
import { ConsultarAuditoriasUseCase } from '../application/consultar.use-case';
import { GestionarAuditoriasUseCase } from '../application/gestionar.use-case';

/**
 * Capa de entrega de Auditorías. El estado de cada requisito y el nivel de
 * preparación los calcula el caso de uso; aquí solo se valida y se delega.
 *
 * ORDEN DE RUTAS: los segmentos fijos ('proceso-sgi') van antes de ':id'.
 */
@Controller('v1/auditorias')
@UseGuards(PermisosGuard)
export class AuditoriasController {
  constructor(
    private readonly consultar: ConsultarAuditoriasUseCase,
    private readonly gestionar: GestionarAuditoriasUseCase,
  ) {}

  @Get()
  @Requiere(PERMISOS.AUDIT_VER)
  async index(@Query(new ZodPipe(listarAuditoriasSchema)) filtro: any) {
    return this.consultar.listar(filtro);
  }

  @Post('proceso-sgi')
  @Requiere(PERMISOS.AUDIT_CREAR)
  async crearProcesoSgi(@Body(new ZodPipe(crearProcesoSgiSchema)) dto: any) {
    return this.gestionar.crearProcesoSgi(dto);
  }

  @Get(':id')
  @Requiere(PERMISOS.AUDIT_VER)
  async detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.consultar.detalle(id);
  }

  @Post()
  @Requiere(PERMISOS.AUDIT_CREAR)
  async crear(@Body(new ZodPipe(crearAuditoriaSchema)) dto: any) {
    return this.gestionar.crear(dto);
  }

  @Post(':id/requisitos')
  @Requiere(PERMISOS.AUDIT_REQUISITOS)
  async fijarRequisito(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(fijarRequisitoSchema)) dto: any,
  ) {
    return this.gestionar.fijarRequisito(id, dto);
  }

  @Post(':id/requisitos/:reqId/aprobar')
  @Requiere(PERMISOS.AUDIT_REQUISITOS)
  async aprobarRequisito(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('reqId', ParseUUIDPipe) reqId: string,
  ) {
    return this.gestionar.aprobarRequisito(id, reqId);
  }

  @Delete(':id')
  @Requiere(PERMISOS.AUDIT_CERRAR)
  async eliminar(@Param('id', ParseUUIDPipe) id: string) {
    return this.gestionar.eliminar(id);
  }

  @Post(':id/cerrar')
  @Requiere(PERMISOS.AUDIT_CERRAR)
  async cerrar(@Param('id', ParseUUIDPipe) id: string) {
    return this.gestionar.cerrar(id);
  }
}
