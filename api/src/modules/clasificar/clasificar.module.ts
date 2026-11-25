import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/tenant/prisma.service';
import { ClasificarController } from './clasificar.controller';

@Module({ controllers: [ClasificarController], providers: [PrismaService] })
export class ClasificarModule {}
