import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { tap } from 'rxjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../tenant/prisma.service';
import { contextoPeticion } from '../tenant/contexto';

/**
 * Auditoría transversal.
 *
 * Se implementa como interceptor y no con llamadas manuales en cada caso de
 * uso porque las llamadas manuales se olvidan: basta un endpoint nuevo escrito
 * con prisa para dejar un hueco en el registro. Aquí, toda escritura queda
 * anotada por construcción.
 */
@Injectable()
export class AuditoriaInterceptor implements NestInterceptor {
  private static readonly ESCRITURA = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
  /**
   * Lecturas que abren o sacan archivos y datos personales (ver, descargar, ZIP, exportar, informes): también se
   * registran, porque la Ley 21.719 exige poder demostrar quién accedió a datos sensibles (licencias, exámenes, sueldos).
   * Los envíos ya registran su propia descarga.
   */
  private static readonly LECTURA = /\/(contenido|descarga|descargar|zip|ficha-pdf|archivo|archivos\/:archivoId|exportar|exportar-zip|export\.csv|informe-pendientes)$/;

  private readonly log = new Logger('Auditoría');

  constructor(private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    const ruta: string = req.route?.path ?? '';
    const lectura = req.method === 'GET' && AuditoriaInterceptor.LECTURA.test(ruta) && !ruta.startsWith('/v1/envios');
    if (!AuditoriaInterceptor.ESCRITURA.has(req.method) && !lectura) return next.handle();

    return next.handle().pipe(
      tap((respuesta) => {
        // El login y la sonda de salud corren FUERA del middleware de sesión,
        // así que no hay contexto y no hay nada que auditar. Sin esta guarda,
        // `contextoActual()` lanza y convierte un login correcto en un 500.
        const sesion = contextoPeticion.getStore();
        if (!sesion) return;

        const { tenantId, usuarioId, ip, userAgent } = sesion;
        // Se registra fuera del ciclo de respuesta: auditar no debe hacer
        // más lenta la operación que audita. Y si el registro falla, la
        // petición del usuario NO falla con él.
        void this.prisma.enTenant((tx) =>
          tx.bitacora.create({
            data: {
              tenantId,
              usuarioId,
              accion: `${req.method} ${req.route?.path ?? req.url}`,
              entidad: req.route?.path?.split('/')[2] ?? 'desconocida',
              // `entidadId` es una columna uuid: si el parámetro de ruta no lo
              // es (o el alta devolvió otra cosa), se guarda NULL en vez de
              // reventar la inserción y perder el registro entero.
              entidadId: uuidO(respuesta?.documentoId ?? respuesta?.id ?? req.params?.id),
              datosDespues: (lectura ? { consulta: req.query } : sinSecretos(req.body)) as Prisma.InputJsonObject,
              ip,
              userAgent,
            },
          }),
        ).catch((e) => this.log.warn(`No se pudo registrar en bitácora: ${e?.message ?? e}`));
      }),
    );
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidO = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null);

/**
 * La bitácora registra QUÉ cambió, no guarda una copia del contenido. Se
 * quitan los secretos y los adjuntos en base64 (un PDF de 5 MB metería una
 * fila de 5 MB en la tabla, y la bitácora está particionada y crece sin
 * borrarse), y se recorta cualquier texto muy largo (cuerpo de plantilla…).
 */
const CAMPOS_FUERA = ['password', 'passwordHash', 'cuentaBancaria', 'token', 'base64', 'docxBase64'];
const MAX_TEXTO = 2000;

const sinSecretos = (body: Record<string, unknown> = {}): Record<string, unknown> => {
  const copia: Record<string, unknown> = { ...body };
  for (const k of CAMPOS_FUERA) delete copia[k];
  for (const [k, v] of Object.entries(copia)) {
    if (typeof v === 'string' && v.length > MAX_TEXTO) {
      copia[k] = v.slice(0, MAX_TEXTO) + `… [recortado, ${v.length} car.]`;
    }
  }
  return copia;
};
