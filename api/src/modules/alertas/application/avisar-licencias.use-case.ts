import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { CORREO, type EnvioCorreo } from '../domain/puertos';

export interface AvisoLicencia {
  tenantId: string;
  para: string[];
  trabajador: string;
  rut: string;
  instalacion: string | null;
  folio: string | null;
  inicio: Date;
  termino: Date;
  dias: number;
  enlace: string;
}

const diaChile = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d);
const dm = (d: Date) => d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const asuntoLicencia = (a: AvisoLicencia) => `Licencia médica por terminar: ${a.trabajador} (último día ${dm(a.termino)})`;

/**
 * Aviso de término de licencia médica: UN correo al usuario elegido al registrarla, el último
 * día hábil antes del término (`fechaAviso`, ver feriados.ts). Corre en cada pasada del
 * programador (8:00–18:00), así que sale en la primera pasada de la mañana de ese día.
 * No depende del interruptor de avisos de vencimiento: es un aviso pedido explícitamente.
 * Si el término ya pasó (la plataforma estuvo apagada), se descarta. Si falla, se reintenta.
 */
@Injectable()
export class AvisarLicenciasUseCase {
  private readonly log = new Logger(AvisarLicenciasUseCase.name);

  constructor(private readonly prisma: PrismaService, @Inject(CORREO) private readonly correo: EnvioCorreo) {}

  /**
   * Estado «Licencia médica» automático: ACTIVO → LICENCIA mientras haya una licencia en curso y
   * LICENCIA → ACTIVO cuando termina. Solo vuelve a ACTIVO a quien tenga licencias registradas aquí
   * (no toca un estado puesto a mano antes del módulo) y nunca toca finiquitados ni suspendidos.
   */
  async sincronizarEstados(tenantId: string, hoy = new Date()) {
    const dia = diaChile(hoy);
    return this.prisma.enTenant(async (tx) => {
      const enCurso = Prisma.sql`EXISTS (SELECT 1 FROM licencias_medicas l WHERE l."trabajadorId" = t.id AND l."deletedAt" IS NULL
                                   AND l."fechaInicio" <= ${dia}::date AND l."fechaTermino" >= ${dia}::date)`;
      const a = await tx.$executeRaw`UPDATE trabajadores t SET estado = 'LICENCIA' WHERE t."deletedAt" IS NULL AND t.estado = 'ACTIVO' AND ${enCurso}`;
      const b = await tx.$executeRaw`UPDATE trabajadores t SET estado = 'ACTIVO' WHERE t.estado = 'LICENCIA' AND NOT ${enCurso}
                                       AND EXISTS (SELECT 1 FROM licencias_medicas l WHERE l."trabajadorId" = t.id)`;
      return { aLicencia: a, aActivo: b };
    }, tenantId);
  }

  async ejecutar(tenantId: string, hoy = new Date()) {
    const dia = diaChile(hoy);
    const filas = await this.prisma.enTenant(
      (tx) => tx.$queryRaw<{ id: string; folio: string | null; fechaInicio: Date; fechaTermino: Date; dias: number; email: string | null;
        nombres: string; apellidos: string; rut: string; instalacion: string | null }[]>`
        SELECT l.id, l.folio, l."fechaInicio", l."fechaTermino", l.dias, u.email, COALESCE(t.nombres, l.nombre) AS nombres, COALESCE(t.apellidos, '') AS apellidos, COALESCE(t.rut, l.rut) AS rut, i.nombre AS instalacion
          FROM licencias_medicas l
          LEFT JOIN trabajadores t ON t.id = l."trabajadorId"
          LEFT JOIN instalaciones i ON i.id = t."instalacionId"
          LEFT JOIN usuarios u ON u.id = l."avisarAId" AND u.activo AND u."deletedAt" IS NULL
         WHERE l."deletedAt" IS NULL AND l."avisoEstado" = 'PENDIENTE' AND l."fechaAviso" <= ${dia}::date`,
      tenantId,
    );
    let enviados = 0;
    for (const l of filas) {
      const marcar = (avisoEstado: string) => this.prisma.enTenant((tx) =>
        tx.licenciaMedica.update({ where: { id: l.id }, data: { avisoEstado, avisadoAt: avisoEstado === 'ENVIADO' ? new Date() : null } }), tenantId);
      if (l.fechaTermino.toISOString().slice(0, 10) < dia || !l.email) { await marcar('DESCARTADO'); continue; }
      try {
        await this.correo.enviarLicencia({
          tenantId, para: [l.email], trabajador: `${l.nombres} ${l.apellidos}`.trim(), rut: l.rut, instalacion: l.instalacion,
          folio: l.folio, inicio: l.fechaInicio, termino: l.fechaTermino, dias: l.dias,
          enlace: `${process.env.WEB_ORIGIN ?? ''}/#/licencias`,
        });
        await marcar('ENVIADO');
        enviados++;
      } catch (e: any) {
        this.log.error(`No se pudo avisar la licencia ${l.id}: ${e?.message ?? e}`); // queda PENDIENTE
      }
    }
    return { enviados };
  }
}
