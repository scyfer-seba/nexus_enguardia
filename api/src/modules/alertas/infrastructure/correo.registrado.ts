import { Logger } from '@nestjs/common';
import type { EnvioCorreo } from '../domain/puertos';
import type { AvisoDocumento } from '../application/evaluar-vencimientos.use-case';
import { asuntoLicencia, type AvisoLicencia } from '../application/avisar-licencias.use-case';
import type { PrismaService } from '../../../common/tenant/prisma.service';

/**
 * Envuelve el transporte real (SMTP o consola) y deja cada correo en `correos_enviados`:
 * lo que lee el módulo «Correos» del administrador. Si el registro falla, el correo igual sale.
 */
export class CorreoRegistrado implements EnvioCorreo {
  private readonly log = new Logger('CorreoRegistrado');

  constructor(private readonly real: EnvioCorreo, private readonly prisma: PrismaService, private readonly conSmtp: boolean) {}

  async enviarAviso(a: AvisoDocumento): Promise<void> {
    const asunto = `Documento por vencer: ${a.tipo} · ${a.trabajador}`;
    await this.conRegistro(a.tenantId, { tipo: a.prueba ? 'PRUEBA' : 'AVISO', para: a.para, asunto, documento: a.tipo, trabajador: a.trabajador, documentoId: a.documentoId ?? null },
      () => this.real.enviarAviso(a));
  }

  async enviarLicencia(a: AvisoLicencia): Promise<void> {
    await this.conRegistro(a.tenantId, { tipo: 'LICENCIA', para: a.para, asunto: asuntoLicencia(a), documento: 'Licencia médica', trabajador: a.trabajador },
      () => this.real.enviarLicencia(a));
  }

  async enviarPrueba(destinatarios: string[], tenantId?: string): Promise<void> {
    await this.conRegistro(tenantId, { tipo: 'PRUEBA', para: destinatarios, asunto: 'Correo de prueba · Alertas por documentación en período de vencimiento' },
      () => this.real.enviarPrueba(destinatarios, tenantId));
  }

  private async conRegistro(tenantId: string | undefined, datos: { tipo: string; para: string[]; asunto: string; documento?: string; trabajador?: string; documentoId?: string | null }, enviar: () => Promise<void>) {
    let error: string | null = null;
    try {
      await enviar();
    } catch (e: any) {
      error = String(e?.message ?? e).slice(0, 500);
      throw e;
    } finally {
      if (tenantId) {
        const estado = error ? 'ERROR' : this.conSmtp ? 'ENVIADO' : 'SIN_SMTP';
        await this.prisma
          .enTenant((tx) => tx.correoEnviado.create({ data: { tenantId, ...datos, estado, error } }), tenantId)
          .catch((e) => this.log.error(`No se pudo registrar el correo «${datos.asunto}»: ${e?.message ?? e}`));
      }
    }
  }
}
