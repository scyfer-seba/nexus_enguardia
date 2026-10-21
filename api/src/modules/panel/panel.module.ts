import { Module } from '@nestjs/common';
import { PanelController } from './panel.controller';
import { PrismaService } from '../../common/tenant/prisma.service';

@Module({ controllers: [PanelController], providers: [PrismaService] })
export class PanelModule {}
