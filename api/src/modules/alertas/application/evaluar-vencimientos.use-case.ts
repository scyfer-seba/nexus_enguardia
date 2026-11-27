import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { CORREO, type EnvioCorreo } from '../domain/puertos';

/** Un documento que está por vencer: lo que lleva el correo de aviso. */
export interface AvisoDocumento {
  para: string[];
  tipo: string;
  trabajador: string;
  cargo: string;
  instalacion: string | null;
  vence: Date;
  diasRestantes: number;
  critico: boolean;
  enlace: string;
  /** Muestra con datos de ejemplo: el asunto lleva «[PRUEBA]» y el correo lo dice. */
  prueba?: boolean;
  /** Para el registro de correos enviados (módulo «Correos»). */
  tenantId?: string;
  documentoId?: string;
}

/** `tenants.config.alertas`: lo que se edita en Configuración → Notificaciones. */
export interface ConfigAlertas {
  activo: boolean;
  destinatarios: string[];
}

export const leerConfigAlertas = (config: unknown): ConfigAlertas => {
  const a = (config as any)?.alertas ?? {};
  return { activo: a.activo === true, destinatarios: Array.isArray(a.destinatarios) ? a.destinatarios : [] };
};

/** Fijos + responsable, sin repetir aunque difieran en mayúsculas o espacios: quien está en ambos recibe UN correo. */
export const destinatariosAviso = (fijos: string[], responsable?: string | null) =>
  [...new Set([...fijos, responsable].map((x) => x?.trim().toLowerCase()).filter((x): x is string => !!x))];

/** AAAA-MM-DD según el reloj de Chile (la plataforma opera en esa zona). */
const diaChile = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d);
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

/**
 * Alerta preventiva por correo: UN aviso por documento, cuando entra a su
 * ventana de aviso (los días de anticipación del tipo, p. ej. 30).
 *
 * Reglas, todas pensadas para no generar ruido:
 *
 * 1. Un solo correo por documento. Al enviarlo se marcan como atendidas todas
 *    las alertas pendientes de ese documento (las de 15, 7 y 1 día ya no
 *    salen). Si el documento se renueva, `cargar-version` reprograma.
 * 2. Solo avisa de lo que AÚN no venció. Los ya vencidos se descartan en
 *    silencio: el aviso es preventivo y esos se ven en el panel.
 * 3. Si el envío falla, la alerta queda PENDIENTE y se reintenta en la
 *    siguiente corrida; un documento con error no frena a los demás.
 * 4. Apagado o sin destinatarios no envía NI marca nada: al encenderlo,
 *    los avisos que correspondan salen entonces.
 */
@Injectable()
export class EvaluarVencimientosUseCase {
  private readonly log = new Logger(EvaluarVencimientosUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CORREO) private readonly correo: EnvioCorreo,
  ) {}

  async ejecutar(tenantId: string, hoy = new Date()): Promise<{ enviados: number; descartados: number; omitido?: string }> {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const cfg = leerConfigAlertas(tenant?.config);
    if (!cfg.activo) return { enviados: 0, descartados: 0, omitido: 'avisos apagados' };

    const pendientes = await this.prisma.enTenant(
      (tx) =>
        tx.alerta.findMany({
          where: { estado: 'PENDIENTE', fechaObjetivo: { lte: hoy } },
          include: {
            documento: {
              include: { tipo: true, responsable: true, trabajador: { include: { cargo: true, instalacion: true } } },
            },
          },
          take: 5000,
        }),
      tenantId,
    );

    // Solo avisa de trabajadores vigentes: activos (o con licencia) y sin término pasado. Un contrato a plazo
    // vencido NO corta el vínculo: si sigue trabajando, el contrato pasa a indefinido (art. 159 N°4 del Código
    // del Trabajo) y hay que regularizarlo, así que sus avisos siguen saliendo.
    const noVigentes = new Set(
      (await this.prisma.enTenant(
        (tx) => tx.$queryRaw<{ id: string }[]>`
          SELECT t.id FROM trabajadores t
           WHERE t.estado NOT IN ('ACTIVO', 'LICENCIA')
              OR t."fechaTermino" < ${hoy}::date`,
        tenantId,
      )).map((r) => r.id),
    );

    const porDocumento = new Map<string, typeof pendientes>();
    for (const a of pendientes) porDocumento.set(a.documentoId, [...(porDocumento.get(a.documentoId) ?? []), a]);

    const hoyChile = diaChile(hoy);
    let enviados = 0;
    let descartados = 0;

    for (const [documentoId, filas] of porDocumento) {
      const d = filas[0].documento;
      const vence = d.fechaVencimiento ? d.fechaVencimiento.toISOString().slice(0, 10) : null;
      const dias = vence ? diasEntre(hoyChile, vence) : -1;

      // Eliminado, sin fecha, ya vencido o de alguien sin vínculo vigente: no hay nada preventivo que avisar.
      if (d.deletedAt || !vence || dias < 0 || noVigentes.has(d.trabajadorId)) {
        await this.cerrar(tenantId, documentoId, 'DESCARTADA');
        descartados++;
        continue;
      }

      const para = destinatariosAviso(cfg.destinatarios, d.responsable?.email);
      if (para.length === 0) continue;

      try {
        await this.correo.enviarAviso({
          tenantId,
          documentoId,
          para,
          tipo: d.tipo.nombre,
          trabajador: `${d.trabajador.nombres} ${d.trabajador.apellidos}`,
          cargo: d.trabajador.cargo?.nombre ?? '—',
          instalacion: d.trabajador.instalacion?.nombre ?? null,
          vence: d.fechaVencimiento!,
          diasRestantes: dias,
          critico: d.tipo.critico,
          // A «Control documental» ya filtrado por los que vencen en 30 días o menos (ver FILTROS_COMPUESTOS en App.jsx).
          enlace: `${process.env.WEB_ORIGIN ?? ''}/#/control?estado=por_vencer`,
        });
      } catch (e: any) {
        this.log.error(`No se pudo avisar el documento ${documentoId}: ${e?.message ?? e}`);
        continue; // sigue PENDIENTE: se reintenta en la próxima corrida
      }

      // Enviado: esta alerta pasa a ENVIADA y las demás del documento (umbrales menores) se descartan.
      const ids = filas.map((f) => f.id);
      await this.prisma.enTenant(async (tx) => {
        await tx.alerta.updateMany({ where: { id: { in: ids } }, data: { estado: 'ENVIADA', enviadaAt: new Date() } });
        await tx.alerta.updateMany({ where: { documentoId, estado: 'PENDIENTE' }, data: { estado: 'DESCARTADA' } });
      }, tenantId);
      enviados++;
    }

    if (enviados || descartados) this.log.log(`Tenant ${tenantId}: ${enviados} aviso(s) enviados, ${descartados} descartados`);
    return { enviados, descartados };
  }

  private cerrar(tenantId: string, documentoId: string, estado: 'DESCARTADA') {
    return this.prisma.enTenant(
      (tx) => tx.alerta.updateMany({ where: { documentoId, estado: 'PENDIENTE' }, data: { estado } }),
      tenantId,
    );
  }
}
