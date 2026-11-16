import { Module } from '@nestjs/common';
import { SgiController } from './interface/sgi.controller';
import { CrearDocumentoSgiUseCase } from './application/crear.use-case';
import { TransicionarUseCase } from './application/transicionar.use-case';
import { ListarSgiUseCase } from './application/listar.use-case';
import { ArchivoSgiUseCase } from './application/archivo.use-case';
import { FirmarSgiUseCase } from './application/firmar.use-case';
import { PrismaDocumentoSgiRepositorio } from './infrastructure/documento-sgi.prisma.repositorio';
import { PrismaProcesoSgiRepositorio } from './infrastructure/proceso-sgi.prisma.repositorio';
import { S3AlmacenSgi, ALMACEN_SGI } from './infrastructure/sgi.almacen';
import { DOCUMENTO_SGI_REPO, PROCESO_SGI_REPO } from './domain/puertos';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Máquina de estados de documentos del SGI. Los puertos se atan a Prisma aquí
 * y solo aquí, igual que en documentos.
 */
@Module({
  controllers: [SgiController],
  providers: [
    PrismaService,
    CrearDocumentoSgiUseCase,
    TransicionarUseCase,
    ListarSgiUseCase,
    ArchivoSgiUseCase,
    FirmarSgiUseCase,
    { provide: DOCUMENTO_SGI_REPO, useClass: PrismaDocumentoSgiRepositorio },
    { provide: PROCESO_SGI_REPO, useClass: PrismaProcesoSgiRepositorio },
    { provide: ALMACEN_SGI, useClass: S3AlmacenSgi },
  ],
  exports: [DOCUMENTO_SGI_REPO],
})
export class SgiModule {}
