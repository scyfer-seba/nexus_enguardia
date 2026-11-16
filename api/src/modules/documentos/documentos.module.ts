import { Module } from '@nestjs/common';
import { DocumentosController } from './interface/documentos.controller';
import { RegistrarDocumentoUseCase } from './application/registrar-documento.use-case';
import { CargarVersionUseCase } from './application/cargar-version.use-case';
import { ListarDocumentosUseCase } from './application/listar-documentos.use-case';
import { ObtenerDescargaUseCase } from './application/obtener-descarga.use-case';
import { ExportarDocumentosUseCase } from './application/exportar-documentos.use-case';
import { AccionesDocumentoUseCase } from './application/acciones-documento.use-case';
import { ExportarZipUseCase } from './application/exportar-zip.use-case';
import { PrismaDocumentoRepositorio } from './infrastructure/prisma-documento.repository';
import { S3StorageAdapter } from './infrastructure/s3-storage.adapter';
import { DOCUMENTO_REPO, STORAGE, BUS } from './domain/puertos';
import { BusEventosRedis } from '../../common/eventos/bus-eventos.redis';
import { BusEventosMemoria } from '../../common/eventos/bus-eventos.memoria';
import { VerificarCargaUseCase } from './application/verificar-carga.use-case';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Los puertos se atan a sus implementaciones aquí y solo aquí. Sustituir S3
 * por otro almacén, o el bus por uno en memoria para las pruebas, es cambiar
 * un `useClass` sin tocar dominio ni casos de uso.
 */
@Module({
  controllers: [DocumentosController],
  providers: [
    PrismaService,
    RegistrarDocumentoUseCase,
    CargarVersionUseCase,
    ListarDocumentosUseCase,
    ObtenerDescargaUseCase,
    ExportarDocumentosUseCase,
    AccionesDocumentoUseCase,
    ExportarZipUseCase,
    VerificarCargaUseCase,
    { provide: DOCUMENTO_REPO, useClass: PrismaDocumentoRepositorio },
    { provide: STORAGE, useClass: S3StorageAdapter },
    {
      // Con REDIS_URL se publica en la cola; sin ella, el adaptador en memoria
      // deja constancia en el registro. Ningún flujo depende del consumidor,
      // así que la aplicación funciona igual y se ahorra un servicio entero
      // en despliegues pequeños.
      provide: BUS,
      useClass: process.env.REDIS_URL ? BusEventosRedis : BusEventosMemoria,
    },
  ],
  exports: [ListarDocumentosUseCase],
})
export class DocumentosModule {}
