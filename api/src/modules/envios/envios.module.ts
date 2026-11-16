import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/tenant/prisma.service';
import { EnviosController } from './interface/envios.controller';
import { AlmacenEnvios } from './infrastructure/envios.almacen';

@Module({ controllers: [EnviosController], providers: [PrismaService, AlmacenEnvios] })
export class EnviosModule {}
