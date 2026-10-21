import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { statfsSync } from 'node:fs';
import { parse } from 'node:path';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';

const GIB = 1024 ** 3;
const limiteSchema = z.object({
  limiteGb: z.number().positive().max(100_000),
  alertaPct: z.number().int().min(1).max(100),
});

/**
 * Espacio del equipo central: disco donde corre la plataforma (la base y los
 * archivos viven ahí), cuánto ocupa la plataforma y el límite/umbral que fija
 * la empresa. El porcentaje es solo de la plataforma (archivos + base).
 */
@Controller('v1/almacenamiento')
@UseGuards(PermisosGuard)
export class AlmacenamientoController {
  private readonly s3 = new S3Client({ region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT, forcePathStyle: !!process.env.S3_ENDPOINT });
  // ponytail: listar el bucket completo cuesta ~1 petición por cada 1.000 objetos; se cachea 60 s.
  private cache?: { en: number; bytes: number };

  constructor(private readonly prisma: PrismaService) {}

  private async bytesDeArchivos() {
    if (this.cache && Date.now() - this.cache.en < 60_000) return this.cache.bytes;
    let bytes = 0;
    let token: string | undefined;
    do {
      const r = await this.s3.send(new ListObjectsV2Command({ Bucket: process.env.S3_BUCKET!, ContinuationToken: token }));
      for (const o of r.Contents ?? []) bytes += o.Size ?? 0;
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    this.cache = { en: Date.now(), bytes };
    return bytes;
  }

  @Get()
  @Requiere(PERMISOS.ADM_CONFIG)
  async estado() {
    const { tenantId } = contextoActual();
    const [t, base, archivos] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } }),
      this.prisma.$queryRaw<{ n: bigint }[]>(Prisma.sql`SELECT pg_database_size(current_database()) AS n`),
      this.bytesDeArchivos(),
    ]);
    const cfg = ((t?.config ?? {}) as any).almacenamiento ?? {};
    const fs = statfsSync(parse(process.cwd()).root);
    const discoTotal = Number(fs.blocks) * Number(fs.bsize);
    const discoLibre = Number(fs.bavail) * Number(fs.bsize);
    const plataforma = archivos + Number(base[0].n);

    // Solo lo que ocupa la plataforma, contra el límite (200 GB por omisión).
    const limiteGb: number = cfg.limiteGb ?? 200;
    const alertaPct: number = cfg.alertaPct ?? 80;
    const limiteBytes = limiteGb * GIB;
    const usadoBytes = plataforma;
    const porcentaje = (usadoBytes / limiteBytes) * 100;
    return {
      disco: { totalBytes: discoTotal, libreBytes: discoLibre },
      plataforma: { archivosBytes: archivos, baseBytes: Number(base[0].n), totalBytes: plataforma },
      limiteGb, alertaPct, limiteBytes, usadoBytes,
      porcentaje: Math.round(porcentaje * 10) / 10,
      enAlerta: porcentaje >= alertaPct,
    };
  }

  @Put()
  @Requiere(PERMISOS.ADM_CONFIG)
  async fijarLimite(@Body(new ZodPipe(limiteSchema)) dto: z.infer<typeof limiteSchema>) {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const config = { ...((t?.config ?? {}) as object), almacenamiento: dto } as Prisma.InputJsonObject;
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { config } });
    return this.estado();
  }
}
