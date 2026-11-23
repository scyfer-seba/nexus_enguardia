import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';
import { leerConfigAlertas } from '../alertas/application/evaluar-vencimientos.use-case';
import { CADA_MS, DESDE_HORA, HASTA_HORA } from '../alertas/application/programador-alertas';

/**
 * Módulo «Correos» (solo administrador): cómo y cada cuánto salen los correos, a quién y de qué documentos.
 * Lee `correos_enviados`, que llena CorreoRegistrado con todo correo que sale de la plataforma.
 */
@Controller('v1/correos')
@UseGuards(PermisosGuard)
export class CorreosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Requiere(PERMISOS.ADM_CONFIG)
  async resumen(@Query('dias') diasParam = '30') {
    const dias = Math.min(Math.max(Number(diasParam) || 30, 1), 365);
    const desde = new Date(Date.now() - dias * 86_400_000);
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const cfg = leerConfigAlertas(t?.config);

    const filas = await this.prisma.enTenant((tx) =>
      tx.correoEnviado.findMany({ where: { createdAt: { gte: desde } }, orderBy: { createdAt: 'desc' }, take: 2000 }),
    );

    const contar = (claves: (string | null | undefined)[]) => {
      const m = new Map<string, number>();
      for (const k of claves) if (k) m.set(k, (m.get(k) ?? 0) + 1);
      return [...m].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n);
    };
    const diaChile = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d);

    return {
      configuracion: {
        activo: cfg.activo,
        destinatarios: cfg.destinatarios,
        smtp: !!process.env.SMTP_URL,
        remitente: process.env.CORREO_DESDE ?? null,
        revisionCadaMinutos: CADA_MS / 60_000,
        horario: { desde: DESDE_HORA, hasta: HASTA_HORA },
      },
      periodoDias: dias,
      total: filas.length,
      porDia: contar(filas.map((f) => diaChile(f.createdAt))).sort((a, b) => a.nombre.localeCompare(b.nombre)),
      porDestinatario: contar(filas.flatMap((f) => f.para)),
      porDocumento: contar(filas.map((f) => f.documento)),
      porTipo: contar(filas.map((f) => f.tipo)),
      porEstado: contar(filas.map((f) => f.estado)),
      filas: filas.slice(0, 300),
    };
  }
}
