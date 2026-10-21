import { Module } from '@nestjs/common';
import { CatalogosController } from './catalogos.controller';
import { PrismaService } from '../../common/tenant/prisma.service';

@Module({ controllers: [CatalogosController], providers: [PrismaService] })
export class CatalogosModule {}
