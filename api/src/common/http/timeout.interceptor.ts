import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  RequestTimeoutException,
} from '@nestjs/common';
import { Observable, TimeoutError, throwError } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

/**
 * Corta cualquier petición que no responda en LIMITE_MS. Sin esto, una llamada
 * a MinIO o a Postgres que se cuelga deja la conexión del cliente abierta para
 * siempre y va consumiendo el pool: unas pocas y la API deja de responder.
 *
 * El `$transaction` de Prisma ya aborta a los 20 s; este techo cubre todo lo
 * demás (S3, trabajo en memoria) y devuelve un 408 legible en vez de un
 * navegador esperando indefinidamente.
 *
 * No afecta a las descargas en streaming (ZIP, CSV): ahí `next.handle()`
 * resuelve enseguida con el stream y el volcado ocurre después.
 */
const LIMITE_MS = 30_000;
/** Contratación lee la cédula con OCR y arma el PDF con Word (~15 s, más si Word abre en frío). */
const LIMITE_LARGO_MS = 90_000;
/** «Cargar documentación» hace OCR de escaneos de varias páginas (~8 s por página escaneada, 4 en paralelo). */
const LIMITE_OCR_MS = 240_000;

@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const url: string = ctx.switchToHttp().getRequest()?.url ?? '';
    return next.handle().pipe(
      timeout(url.startsWith('/v1/clasificar') ? LIMITE_OCR_MS : url.startsWith('/v1/contratacion/') ? LIMITE_LARGO_MS : LIMITE_MS),
      catchError((err) =>
        err instanceof TimeoutError
          ? throwError(
              () =>
                new RequestTimeoutException({
                  code: 'tiempo_agotado',
                  detail: 'La operación tardó demasiado. Vuelve a intentarlo en unos segundos.',
                }),
            )
          : throwError(() => err),
      ),
    );
  }
}
