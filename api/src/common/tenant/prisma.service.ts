import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { contextoActual } from './contexto';

/**
 * Envoltorio de Prisma que fija el tenant en la sesión de PostgreSQL antes de
 * cualquier consulta. A partir de ahí manda Row Level Security: aunque un
 * repositorio escriba un WHERE incompleto, la base no devuelve filas de otro
 * cliente.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  async onModuleInit() {
    await this.$connect();
  }

  /**
   * Ejecuta el trabajo dentro de una transacción con `app.tenant_id` fijado.
   * El tercer parámetro `true` de set_config lo hace local a la transacción,
   * de modo que el valor se descarta al terminar aunque la conexión vuelva al
   * pool y la reutilice otro cliente.
   *
   * Se reintenta UNA vez ante un error transitorio de conexión: en un portátil
   * que se suspende o cambia de red (Wi-Fi ↔ hotspot), el pool de Prisma queda
   * con sockets muertos y toda transacción falla con "Unable to start a
   * transaction in the given time" hasta reiniciar el proceso. Con el reintento
   * —previo `$disconnect()` que descarta el pool viciado— el servicio se
   * recupera solo.
   */
  async enTenant<T>(fn: (tx: PrismaClient) => Promise<T>, tenantId?: string): Promise<T> {
    const id = tenantId ?? contextoActual().tenantId;
    const ejecutar = () =>
      this.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${id}, true)`;
          return fn(tx as PrismaClient);
        },
        // Márgenes holgados: un pico de concurrencia (varios navegadores
        // cargando a la vez) no debe convertirse en un 500 instantáneo.
        { maxWait: 15_000, timeout: 20_000 },
      );

    try {
      return await ejecutar();
    } catch (e) {
      if (!esErrorTransitorioDeConexion(e)) throw e;
      // Descarta el pool con sockets muertos y reconecta antes de reintentar.
      await this.$disconnect().catch(() => {});
      await this.$connect();
      return ejecutar();
    }
  }
}

const SEÑALES_TRANSITORIAS = [
  'Unable to start a transaction',
  "Can't reach database server",
  'Connection reset by peer',
  'connection closed',
  'ECONNRESET',
  'ETIMEDOUT',
  'P1001',
  'P1017',
  'P2024',
];

function esErrorTransitorioDeConexion(e: unknown): boolean {
  const texto = `${(e as { code?: string })?.code ?? ''} ${(e as Error)?.message ?? ''}`;
  return SEÑALES_TRANSITORIAS.some((s) => texto.includes(s));
}
