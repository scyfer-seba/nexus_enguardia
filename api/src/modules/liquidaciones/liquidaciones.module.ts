import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/tenant/prisma.service';
import { LiquidacionesController } from './interface/liquidaciones.controller';
import { ALMACEN_LIQUIDACION, S3AlmacenLiquidacion } from './infrastructure/liquidaciones.almacen';

@Module({
  controllers: [LiquidacionesController],
  providers: [PrismaService, { provide: ALMACEN_LIQUIDACION, useClass: S3AlmacenLiquidacion }],
})
export class LiquidacionesModule {}
