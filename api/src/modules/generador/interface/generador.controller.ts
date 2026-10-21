import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { enviarInline } from '../../../common/http/enviar-inline';
import { PermisosGuard, Requiere } from '../../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import { componerPlantillaSchema, crearPlantillaSchema, generarSchema, subirVersionPlantillaSchema } from '../../../../packages/domain/generador.schema';
import { ZodPipe } from '../../documentos/interface/zod.pipe';
import { GenerarUseCase } from '../application/generar.use-case';
import { EmitirUseCase } from '../application/emitir.use-case';
import { PlantillasUseCase } from '../application/plantillas.use-case';

/**
 * Generador documental. `generar` produce siempre un BORRADOR; `emitir` es un
 * paso aparte con permiso propio (GEN_EMITIR).
 */
@Controller('v1/generador')
@UseGuards(PermisosGuard)
export class GeneradorController {
  constructor(
    private readonly generar: GenerarUseCase,
    private readonly emitir: EmitirUseCase,
    private readonly plantillas: PlantillasUseCase,
  ) {}

  @Get('plantillas')
  @Requiere(PERMISOS.GEN_VER)
  async listarPlantillas() {
    return this.plantillas.listar();
  }

  @Get('plantillas/versiones/:id')
  @Requiere(PERMISOS.GEN_VER)
  async detalleVersion(@Param('id', ParseUUIDPipe) id: string) {
    return this.plantillas.detalleVersion(id);
  }

  @Post('plantillas')
  @Requiere(PERMISOS.GEN_GENERAR)
  async crearPlantilla(@Body(new ZodPipe(crearPlantillaSchema)) dto: any) {
    return this.plantillas.crear(dto);
  }

  @Post('plantillas/:id/versiones')
  @Requiere(PERMISOS.GEN_GENERAR)
  async subirVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(subirVersionPlantillaSchema)) dto: any,
  ) {
    return this.plantillas.subirVersion(id, dto);
  }

  /** Compone una versión de plantilla dentro de la plataforma (sin subir .docx). */
  @Post('plantillas/:id/componer')
  @Requiere(PERMISOS.GEN_GENERAR)
  async componer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(componerPlantillaSchema)) dto: any,
  ) {
    return this.plantillas.componer(id, dto);
  }

  @Post()
  @Requiere(PERMISOS.GEN_GENERAR)
  async generarDocumento(@Body(new ZodPipe(generarSchema)) dto: any) {
    return this.generar.ejecutar(dto);
  }

  @Get(':id/contenido')
  @Requiere(PERMISOS.GEN_VER)
  async contenido(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const c = await this.emitir.contenido(id);
    enviarInline(res, c.buffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', c.nombre);
  }

  @Post(':id/emitir')
  @Requiere(PERMISOS.GEN_EMITIR)
  async emitirDocumento(@Param('id', ParseUUIDPipe) id: string) {
    return this.emitir.ejecutar(id);
  }
}
