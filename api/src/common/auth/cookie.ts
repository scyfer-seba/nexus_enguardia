/**
 * Parámetros de la cookie de sesión y de la vida del token, en UN solo sitio.
 *
 * Antes estaban duplicados entre `auth.controller` (cookie) y `auth.service`
 * (token). Si las dos duraciones se separan, el navegador cree tener sesión y
 * cada petición responde 401 sin explicación. Ahora los tres consumidores
 * —login, renovación deslizante en el middleware y `/auth/yo`— leen de aquí.
 */

/** Vida del token y de la cookie, en minutos. Por defecto 7 días. */
export const TTL_MINUTOS = Number(process.env.SESION_MINUTOS ?? 10_080);

/**
 * `secure` marca la cookie como "solo por HTTPS". En una instalación de
 * oficina servida por HTTP hay que ponerlo en false explícitamente, o el
 * navegador acepta el login y no guarda nada.
 */
export const COOKIE_SEGURA = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE === 'true'
  : process.env.NODE_ENV === 'production';

/**
 * `strict` impide que la cookie viaje desde otro origen. Si el frontend se
 * sirve desde un dominio distinto al de la API hace falta 'none' (que exige
 * HTTPS).
 */
export const COOKIE_SAMESITE = (process.env.COOKIE_SAMESITE ?? 'strict') as 'strict' | 'lax' | 'none';

/** Opciones con las que se escribe (y se borra) la cookie `eg_sesion`. */
export const opcionesCookieSesion = () => ({
  httpOnly: true,
  sameSite: COOKIE_SAMESITE,
  secure: COOKIE_SEGURA,
  maxAge: TTL_MINUTOS * 60_000,
  path: '/',
});
