import { Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { contextoPeticion } from '../tenant/contexto';
import { AuthService } from './auth.service';
import { opcionesCookieSesion } from './cookie';

/**
 * Cada cuántos segundos, como mucho, se re-firma el token. Sin este umbral se
 * firmaría uno nuevo en CADA petición (varias por pantalla); con él, una
 * sesión activa se renueva de forma perezosa y la que queda inactiva caduca a
 * su hora.
 */
const RENOVAR_TRAS_SEGUNDOS = 15 * 60;

/**
 * Abre el contexto de la petición: tenant, usuario y permisos. Todo lo que
 * corre después (repositorios, auditoría, guards) lo lee de aquí, así que
 * este middleware es el único punto donde se decide "quién eres".
 */
@Injectable()
export class SesionMiddleware implements NestMiddleware {
  constructor(private readonly auth: AuthService) {}

  async use(req: any, res: any, next: () => void) {
    const token = req.cookies?.eg_sesion ?? req.headers.authorization?.replace(/^Bearer /i, '');
    if (!token) {
      throw new UnauthorizedException({ code: 'sin_sesion', detail: 'Inicia sesión para continuar.' });
    }

    let sesion;
    try {
      sesion = await this.auth.verificar(token);
    } catch {
      throw new UnauthorizedException({ code: 'sesion_expirada', detail: 'Tu sesión expiró. Vuelve a entrar.' });
    }

    // Los permisos se leen de la base en CADA petición, no del token: con
    // solo 6 usuarios reales el costo es insignificante, y evita la clase
    // entera de bugs donde un permiso nuevo (o quitado) no se aplicaba hasta
    // que esa persona salía y volvía a entrar. El token solo prueba identidad
    // (quién eres); la autorización (qué puedes hacer) siempre es fresca.
    const permisos = await this.auth.permisosDeUsuario(sesion.usuarioId);

    // Sesión deslizante: si el token ya tiene cierta edad, se re-emite (con
    // estos mismos permisos frescos) y se renueva la cookie. Así una sesión
    // en uso no caduca nunca a mitad de trabajo (que era lo que ocultaba
    // módulos del menú tras un rato quieto); sólo caduca la que queda
    // realmente inactiva todo el TTL. Si la re-firma falla, la sesión actual
    // sigue siendo válida y no se interrumpe nada.
    const edadSegundos = Math.floor(Date.now() / 1000) - sesion.emitidoEn;
    if (edadSegundos > RENOVAR_TRAS_SEGUNDOS && typeof res?.cookie === 'function') {
      try {
        const fresco = await this.auth.emitirToken(sesion.usuarioId, sesion.tenantId, permisos);
        res.cookie('eg_sesion', fresco, opcionesCookieSesion());
      } catch {
        /* la sesión vigente basta para esta petición */
      }
    }

    contextoPeticion.run(
      {
        tenantId: sesion.tenantId,
        usuarioId: sesion.usuarioId,
        permisos: new Set(permisos),
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        requestId: req.headers['x-request-id'] ?? randomUUID(),
      },
      next,
    );
  }
}
