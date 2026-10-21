import type { Aviso } from '../application/evaluar-vencimientos.use-case';

export const CORREO = Symbol('EnvioCorreo');

/** Puerto de notificación. En local imprime en consola; en producción, SES. */
export interface EnvioCorreo {
  enviarDigesto(aviso: Aviso): Promise<void>;
}
