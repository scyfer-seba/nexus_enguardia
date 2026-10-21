import { Module } from '@nestjs/common';
import { GeneradorController } from './interface/generador.controller';
import { GenerarUseCase } from './application/generar.use-case';
import { EmitirUseCase } from './application/emitir.use-case';
import { PlantillasUseCase } from './application/plantillas.use-case';
import { PrismaPlantillaRepositorio } from './infrastructure/plantilla.prisma.repositorio';
import { PrismaGeneradoRepositorio } from './infrastructure/generado.prisma.repositorio';
import { S3AlmacenDocx } from './infrastructure/docx.almacen';
import { PLANTILLA_REPO, GENERADO_REPO, ALMACEN_DOCX } from './domain/puertos';
import { MotorLegalModule } from '../motor-legal/motor-legal.module';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Generador documental. Importa MotorLegalModule para congelar qué versión de
 * cada regla legal se resolvió al generar.
 */
@Module({
  imports: [MotorLegalModule],
  controllers: [GeneradorController],
  providers: [
    PrismaService,
    GenerarUseCase,
    EmitirUseCase,
    PlantillasUseCase,
    { provide: PLANTILLA_REPO, useClass: PrismaPlantillaRepositorio },
    { provide: GENERADO_REPO, useClass: PrismaGeneradoRepositorio },
    { provide: ALMACEN_DOCX, useClass: S3AlmacenDocx },
  ],
})
export class GeneradorModule {}
