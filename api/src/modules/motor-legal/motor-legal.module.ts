import { Module } from '@nestjs/common';
import { ResolverReglaUseCase } from './application/resolver.use-case';
import { PrismaReglaLegalRepositorio } from './infrastructure/regla-legal.prisma.repositorio';
import { REGLA_LEGAL_REPO } from './domain/puertos';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Motor legal: SIN pantalla ni endpoint propio (se quitaron — nadie los
 * llamaba, ver GUARDIA-CORE.md ronda 16 sep). Sigue vivo como motor interno:
 * exporta `ResolverReglaUseCase` para que el generador congele qué versión de
 * cada regla resolvió al emitir un documento (`generar.use-case.ts`).
 */
@Module({
  providers: [
    PrismaService,
    ResolverReglaUseCase,
    { provide: REGLA_LEGAL_REPO, useClass: PrismaReglaLegalRepositorio },
  ],
  exports: [ResolverReglaUseCase],
})
export class MotorLegalModule {}
