import type { Response } from 'express';

/**
 * Entrega un archivo para verlo en el navegador (no para descargarlo). Se sirve
 * por la API (mismo origen que la web) en vez de una URL firmada: así el visor
 * puede leerlo sin CORS y con la cookie de sesión.
 */
export function enviarInline(res: Response, contenido: Buffer, mime: string, nombre: string) {
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `inline; filename="${nombre.replace(/[^\w.\- ]/g, '_').slice(0, 160)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(contenido);
}
