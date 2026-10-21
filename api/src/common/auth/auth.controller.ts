import { Body, Controller, Get, HttpException, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { opcionesCookieSesion } from './cookie';

/**
 * Freno de fuerza bruta por IP, en memoria.
 *
 * El bloqueo por cuenta (en AuthService) frena los reintentos contra UNA
 * cuenta; esto corta el rociado de credenciales contra MUCHAS cuentas desde el
 * mismo origen. Cada intento (acierto o fallo) cuenta. Ventana deslizante.
 */
// Generoso a propósito: un terminal compartido en una instalación puede tener
// a muchos guardias entrando en pocos minutos. Lo que corta es el rociado
// automático (cientos de intentos/hora desde un origen). El freno fino por
// contraseña equivocada lo pone el bloqueo por cuenta en AuthService.
const VENTANA_MS = 15 * 60_000;
const MAX_POR_VENTANA = 100;
const intentosPorIp = new Map<string, number[]>();

function frenarLoginPorIp(ip: string): void {
  const ahora = Date.now();
  const recientes = (intentosPorIp.get(ip) ?? []).filter((t) => ahora - t < VENTANA_MS);
  recientes.push(ahora);
  intentosPorIp.set(ip, recientes);
  // Techo de memoria: si la tabla crece demasiado (muchos orígenes), se purga
  // lo caducado y, en el peor caso, se vacía entera.
  if (intentosPorIp.size > 2000) {
    for (const [k, v] of intentosPorIp) {
      const vivos = v.filter((t) => ahora - t < VENTANA_MS);
      if (vivos.length) intentosPorIp.set(k, vivos);
      else intentosPorIp.delete(k);
    }
    if (intentosPorIp.size > 4000) intentosPorIp.clear();
  }
  if (recientes.length > MAX_POR_VENTANA) {
    throw new HttpException(
      { code: 'demasiados_intentos', detail: 'Demasiados intentos de acceso desde esta red. Espera unos minutos.' },
      429,
    );
  }
}

@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  async login(@Body() body: { email: string; password: string }, @Req() req: any, @Res({ passthrough: true }) res: any) {
    frenarLoginPorIp(req.ip ?? 'desconocida');
    const r = await this.auth.login(body.email, body.password, req.ip);

    // El token de acceso también va en cookie httpOnly para que el navegador
    // no lo guarde en localStorage, donde cualquier XSS podría leerlo.
    res.cookie('eg_sesion', r.token, opcionesCookieSesion());
    return r;
  }

  /**
   * Quién soy. La usa la aplicación al recargar la página: la cookie sigue
   * viva pero el navegador ya no recuerda el nombre ni los permisos.
   *
   * De paso renueva la cookie: abrir la aplicación cuenta como actividad, así
   * que la ventana de expiración vuelve a empezar desde cero.
   */
  @Get('yo')
  async yo(@Req() req: any, @Res({ passthrough: true }) res: any) {
    const token = req.cookies?.eg_sesion ?? req.headers.authorization?.replace(/^Bearer /i, '');
    if (!token) throw new UnauthorizedException({ code: 'sin_sesion', detail: 'Inicia sesión para continuar.' });
    try {
      const perfil = await this.auth.perfil(token);
      const s = await this.auth.verificar(token);
      const fresco = await this.auth.emitirToken(s.usuarioId, s.tenantId, [...s.permisos]);
      res.cookie('eg_sesion', fresco, opcionesCookieSesion());
      return perfil;
    } catch {
      throw new UnauthorizedException({ code: 'sesion_expirada', detail: 'Tu sesión expiró. Vuelve a entrar.' });
    }
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: any) {
    // Los atributos deben coincidir con los del login o el navegador ignora
    // el borrado y la sesión sigue viva hasta que expire el token.
    res.clearCookie('eg_sesion', opcionesCookieSesion());
    return { ok: true };
  }
}
