import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { BusEventos, EventoDominio } from '../../modules/documentos/domain/puertos';
import { contextoActual } from '../tenant/contexto';

/**
 * Bus de eventos de dominio sobre BullMQ.
 *
 * Los módulos no se llaman entre sí: publican hechos. Auditoría, alertas y
 * notificaciones son suscriptores. Así el módulo documental no necesita saber
 * que existe el de alertas, y agregar un consumidor nuevo (por ejemplo, OCR)
 * no toca el flujo principal.
 */
@Injectable()
export class BusEventosRedis implements BusEventos {
  private readonly cola = new Queue('eventos-dominio', {
    connection: { url: process.env.REDIS_URL! },
  });

  async publicar(evento: EventoDominio): Promise<void> {
    const { tenantId, usuarioId, requestId } = contextoActual();
    await this.cola.add(
      evento.nombre,
      { ...evento.payload, tenantId, usuarioId, requestId, emitidoAt: new Date().toISOString() },
      { removeOnComplete: 1000, attempts: 5, backoff: { type: 'exponential', delay: 2000 } },
    );
  }
}
