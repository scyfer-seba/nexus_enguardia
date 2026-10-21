import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../tenant/prisma.service';

/** Sonda de vida para docker, el balanceador y el despliegue blue-green. */
@Controller('salud')
export class SaludController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async estado() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { estado: 'ok', versión: process.env.npm_package_version ?? 'dev', hora: new Date().toISOString() };
  }
}
