import { Module } from '@nestjs/common';
import { ReportesController } from './interface/reportes.controller';
import { EjecutarReporteUseCase } from './application/ejecutar-reporte.use-case';
import { PrismaService } from '../../common/tenant/prisma.service';

@Module({
  controllers: [ReportesController],
  providers: [PrismaService, EjecutarReporteUseCase],
})
export class ReportesModule {}
