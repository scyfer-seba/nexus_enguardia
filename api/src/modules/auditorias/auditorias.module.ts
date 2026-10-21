import { Module } from '@nestjs/common';
import { AuditoriasController } from './interface/auditorias.controller';
import { ConsultarAuditoriasUseCase } from './application/consultar.use-case';
import { GestionarAuditoriasUseCase } from './application/gestionar.use-case';
import { PrismaAuditoriaRepositorio } from './infrastructure/auditoria.prisma.repositorio';
import { AUDITORIA_REPO } from './domain/puertos';
import { SgiModule } from '../sistema-gestion/sgi.module';
import { PrismaService } from '../../common/tenant/prisma.service';

@Module({
  // SgiModule exporta DOCUMENTO_SGI_REPO: el proceso de auditoría lee los
  // documentos del SGI en estado VIGENTE.
  imports: [SgiModule],
  controllers: [AuditoriasController],
  providers: [
    PrismaService,
    ConsultarAuditoriasUseCase,
    GestionarAuditoriasUseCase,
    { provide: AUDITORIA_REPO, useClass: PrismaAuditoriaRepositorio },
  ],
})
export class AuditoriasModule {}
