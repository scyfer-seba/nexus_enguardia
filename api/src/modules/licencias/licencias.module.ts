import { Module } from '@nestjs/common';
import { PrismaService } from '../../common/tenant/prisma.service';
import { S3StorageAdapter } from '../documentos/infrastructure/s3-storage.adapter';
import { LicenciasController } from './licencias.controller';
import { AlertasModule } from '../alertas/alertas.module';

@Module({ imports: [AlertasModule], controllers: [LicenciasController], providers: [PrismaService, S3StorageAdapter] })
export class LicenciasModule {}
