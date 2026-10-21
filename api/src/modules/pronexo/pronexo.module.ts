import { Module } from '@nestjs/common';
import { PronexoController } from './interface/pronexo.controller';
import { ListarPronexoUseCase } from './application/listar-pronexo.use-case';
import { ResumenPronexoUseCase } from './application/resumen-pronexo.use-case';
import { CrearPronexoUseCase } from './application/crear-pronexo.use-case';
import { ActualizarPronexoUseCase } from './application/actualizar-pronexo.use-case';
import { EliminarPronexoUseCase } from './application/eliminar-pronexo.use-case';
import { ExportarPronexoUseCase } from './application/exportar-pronexo.use-case';
import { PrismaPronexoRepositorio } from './infrastructure/prisma-pronexo.repository';
import { PRONEXO_REPO } from './domain/puertos';
import { PrismaService } from '../../common/tenant/prisma.service';

@Module({
  controllers: [PronexoController],
  providers: [
    PrismaService,
    ListarPronexoUseCase,
    ResumenPronexoUseCase,
    CrearPronexoUseCase,
    ActualizarPronexoUseCase,
    EliminarPronexoUseCase,
    ExportarPronexoUseCase,
    { provide: PRONEXO_REPO, useClass: PrismaPronexoRepositorio },
  ],
})
export class PronexoModule {}
