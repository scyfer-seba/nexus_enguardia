import type { AvisoDocumento } from '../application/evaluar-vencimientos.use-case';
import type { AvisoLicencia } from '../application/avisar-licencias.use-case';

export const CORREO = Symbol('EnvioCorreo');

/** Puerto de notificación. Sin SMTP_URL imprime en consola; con ella envía por SMTP. */
export interface EnvioCorreo {
  /** Un correo por documento que está por vencer. */
  enviarAviso(aviso: AvisoDocumento): Promise<void>;
  /** Aviso de término de licencia médica al usuario elegido. */
  enviarLicencia(aviso: AvisoLicencia): Promise<void>;
  /** Correo de prueba: sirve para comprobar remitente, servidor y bandeja de entrada. */
  enviarPrueba(destinatarios: string[], tenantId?: string): Promise<void>;
}
