// Servidor estático de producción para el build de Vite (web/dist).
//
// Reemplaza a `vite` (servidor de desarrollo) para tráfico real sostenido:
// sirve los archivos ya compilados y minificados en vez de recompilar al
// vuelo en cada request. Mantiene el mismo contrato que tenía el proxy de
// Vite (mismo puerto, mismas rutas /api y /enguardia-documentos) para que
// nada más en la plataforma tenga que cambiar (S3_ENDPOINT_PUBLICO, CORS,
// bookmarks de los usuarios, firewall).
import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'node:path';
import fs from 'node:fs';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, 'dist');
const PUERTO = Number(process.env.WEB_PORT ?? 8000);

const app = express();
app.disable('x-powered-by');

// Cabeceras de seguridad (las mismas que web/vercel.json: mantenerlas iguales).
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; " +
  "frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000'); // el navegador lo ignora por HTTP
  next();
});

// El frontend llama a /api/... — se reenvía a la API. `changeOrigin:true`
// porque la API no depende del Host para nada (a diferencia de MinIO).
// Reenvía la IP real del cliente: sin esto todo llegaría como 127.0.0.1 y el
// freno de login por IP y la bitácora perderían sentido.
// Contratación (OCR de cédula + PDF con Word) puede pasar los 35 s: proxy propio con más plazo.
app.use(
  '/api/v1/contratacion',
  createProxyMiddleware({
    target: 'http://localhost:3000/v1/contratacion',
    changeOrigin: true,
    proxyTimeout: 95_000,
    timeout: 95_000,
    on: { proxyReq: (proxyReq, req) => { const ip = req.socket?.remoteAddress; if (ip) proxyReq.setHeader('x-forwarded-for', ip); } },
  }),
);
// Cargar documentación: OCR de escaneos largos (hasta 4 min).
app.use(
  '/api/v1/clasificar',
  createProxyMiddleware({
    target: 'http://localhost:3000/v1/clasificar',
    changeOrigin: true,
    proxyTimeout: 245_000,
    timeout: 245_000,
    on: { proxyReq: (proxyReq, req) => { const ip = req.socket?.remoteAddress; if (ip) proxyReq.setHeader('x-forwarded-for', ip); } },
  }),
);
app.use(
  '/api',
  createProxyMiddleware({
    target: 'http://localhost:3000',
    changeOrigin: true,
    pathRewrite: { '^/api': '' },
    proxyTimeout: 35_000,
    timeout: 35_000,
    on: {
      proxyReq: (proxyReq, req) => {
        const ip = req.socket?.remoteAddress;
        if (ip) proxyReq.setHeader('x-forwarded-for', ip);
      },
    },
  }),
);

// Archivos subidos/descargados con URL firmada directo al almacén. Se
// reenvía por el mismo origen para no exponer MinIO ni configurar CORS.
// `changeOrigin:false` conserva el Host, que es parte de la firma S3: la API
// firma con S3_ENDPOINT_PUBLICO = este mismo origen (no toca al migrar).
//
// OJO: mapeado con `pathFilter` (no `app.use('/enguardia-documentos', ...)`).
// Express recorta el prefijo del mount ANTES de que la libería lo vea, y acá
// MinIO en `forcePathStyle` necesita el prefijo como primer segmento (es el
// nombre del bucket): recortarlo hace que MinIO lea el tenantId como si
// fuera el bucket y la firma no calza nunca (403 SignatureDoesNotMatch).
app.use(
  createProxyMiddleware({
    pathFilter: '/enguardia-documentos',
    target: 'http://localhost:9000',
    changeOrigin: false,
    proxyTimeout: 60_000,
    timeout: 60_000,
    // Subidas desde la web: llegan por el origen con que se abrió la app y traen el Host que se firmó
    // (ver porEsteOrigen en datos.js). Sin esto, abrir por localhost u otra IP rompe la firma.
    on: {
      proxyReq: (proxyReq, req) => {
        const h = req.headers['x-host-firmado'];
        if (h) { proxyReq.setHeader('host', h); proxyReq.removeHeader('x-host-firmado'); }
      },
    },
  }),
);

// Estáticos del build: los archivos con hash en el nombre (JS/CSS de Vite)
// se cachean fuerte porque cambian de nombre si cambia el contenido;
// index.html nunca se cachea, para que un despliegue nuevo se vea al
// recargar sin tener que purgar caché a mano.
app.use(
  express.static(DIST, {
    index: false,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }),
);

// SPA: cualquier ruta que no sea un archivo ni /api/enguardia-documentos cae
// en index.html (por si en algún momento se navega directo a una URL interna).
app.get('*', (req, res) => {
  res.sendFile(path.join(DIST, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } });
});

// HTTPS si hay certificado (WEB_CERT / WEB_KEY, ver CLAUDE.md «HTTPS»). Sin él, HTTP como siempre.
const HOST = process.env.WEB_HOST ?? '0.0.0.0';
if (process.env.WEB_CERT && process.env.WEB_KEY) {
  https.createServer({ cert: fs.readFileSync(process.env.WEB_CERT), key: fs.readFileSync(process.env.WEB_KEY) }, app)
    .listen(PUERTO, HOST, () => console.log(`web ENGUARDIA (producción) escuchando en https://${HOST}:${PUERTO}`));
} else {
  app.listen(PUERTO, HOST, () => console.log(`web ENGUARDIA (producción) escuchando en http://${HOST}:${PUERTO}`));
}
