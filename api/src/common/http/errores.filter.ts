import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ErrorDominio } from '../../modules/documentos/domain/documento';

/**
 * Traduce cualquier excepción a un cuerpo con forma estable (RFC 7807).
 * El frontend puede confiar siempre en `code` y `detail`, y nunca recibe
 * trazas de pila ni mensajes de PostgreSQL, que filtrarían la estructura
 * interna de la base.
 */
@Catch()
export class ErroresFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();

    if (error instanceof HttpException) {
      const cuerpo = error.getResponse() as Record<string, unknown>;
      return res.status(error.getStatus()).json({
        code: cuerpo.code ?? 'error',
        detail: cuerpo.detail ?? cuerpo.message ?? error.message,
        errores: cuerpo.errores,
      });
    }

    if (error instanceof ErrorDominio) {
      return res.status(422).json({ code: error.code, detail: error.message });
    }

    // Texto con byte nulo (p. ej. «?q=%00»): PostgreSQL lo rechaza (22021). Es entrada inválida, no un fallo nuestro.
    if ((error as any)?.meta?.code === '22021' || /22021/.test((error as any)?.message ?? '')) {
      return res.status(400).json({ code: 'texto_invalido', detail: 'El texto enviado contiene caracteres no permitidos.' });
    }

    // Se registra la ruta junto al error: un 500 sin contexto obliga a
    // adivinar cuál de las veinte peticiones de la pantalla falló.
    this.log.error(`${req?.method} ${req?.url}`, error instanceof Error ? error.stack : String(error));
    return res.status(500).json({
      code: 'error_interno',
      detail: 'Algo falló de nuestro lado. Vuelve a intentarlo en unos segundos.',
    });
  }
}
