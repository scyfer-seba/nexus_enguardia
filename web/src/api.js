/**
 * Cliente HTTP de la API.
 *
 * `credentials: 'include'` es lo que hace que la cookie de sesión httpOnly
 * viaje sola: el token nunca toca localStorage, donde un XSS podría leerlo.
 */
const base = '/api';

async function pedir(ruta, opciones = {}) {
  const r = await fetch(base + ruta, {
    ...opciones,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opciones.headers ?? {}) },
  });
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(cuerpo.detail ?? 'Error de red'), cuerpo);
  return cuerpo;
}

export const api = {
  salud: () => pedir('/salud'),
  login: (email, password) => pedir('/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => pedir('/v1/auth/logout', { method: 'POST' }),
  documentos: (filtros = {}) => pedir('/v1/documentos?' + new URLSearchParams(filtros)),
  descarga: (id) => pedir(`/v1/documentos/${id}/descarga`),
};
