import { Injectable, Logger } from '@nestjs/common';
import type { BusEventos, EventoDominio } from '../../modules/documentos/domain/puertos';
import { contextoActual } from '../tenant/contexto';

/**
 * Bus de eventos sin Redis.
 *
 * Los eventos de dominio de este sistema son avisos, no órdenes: ningún flujo
 * depende de que se procesen. El único consumidor que existe hoy los escribe
 * en el registro, y las alertas se calculan consultando la base directamente,
 * no reaccionando a eventos.
 *
 * Eso permite prescindir de Redis por completo cuando no está disponible —un
 * despliegue gratuito, o un equipo en la oficina— sin perder nada funcional.
 * El día que un suscriptor haga trabajo de verdad (antivirus, OCR), este
 * adaptador deja de servir y hay que volver a BullMQ; por eso queda dicho
 * aquí y no en una nota suelta.
 */
@Injectable()
export class BusEventosMemoria implements BusEventos {
  private readonly log = new Logger('Eventos');

  async publicar(evento: EventoDominio): Promise<void> {
    // `contextoActual` puede no existir si algo publica fuera de una petición
    // (por ejemplo desde el worker); no debe tumbar la publicación.
    let contexto: Record<string, unknown> = {};
    try {
      const { tenantId, usuarioId, requestId } = contextoActual();
      contexto = { tenantId, usuarioId, requestId };
    } catch {
      contexto = { origen: 'proceso-sin-peticion' };
    }

    this.log.log(`${evento.nombre} ${JSON.stringify({ ...evento.payload, ...contexto })}`);
  }
}
