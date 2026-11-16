import { Injectable, Logger } from '@nestjs/common';
import type { EnvioCorreo } from '../domain/puertos';
import type { AvisoDocumento } from '../application/evaluar-vencimientos.use-case';

/**
 * Adaptador de correo sin SMTP: escribe el aviso en el registro con el mismo
 * contenido que tendría el correo real. Sirve para probar el flujo completo
 * sin enviar nada ni ensuciar bandejas de entrada.
 */
@Injectable()
export class CorreoConsola implements EnvioCorreo {
  private readonly log = new Logger('AvisoSinSmtp');

  async enviarAviso(a: AvisoDocumento): Promise<void> {
    this.log.log(
      `Para: ${a.para.join(', ')} | ${a.critico ? '[CRÍTICO] ' : ''}${a.tipo} · ${a.trabajador} · vence ${a.vence.toLocaleDateString('es-CL')} (en ${a.diasRestantes} d)`,
    );
  }

  async enviarPrueba(destinatarios: string[]): Promise<void> {
    this.log.log(`Correo de prueba (sin SMTP, no se envía) para: ${destinatarios.join(', ')}`);
  }
}
