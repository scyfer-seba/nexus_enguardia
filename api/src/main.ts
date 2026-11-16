import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';
import { ErroresFilter } from './common/http/errores.filter';
import { TimeoutInterceptor } from './common/http/timeout.interceptor';

/**
 * PostgreSQL devuelve `bigint` en cualquier `count()` y Prisma lo entrega como
 * BigInt, que `JSON.stringify` no sabe serializar: la respuesta muere con
 * "Do not know how to serialize a BigInt". La forma correcta es convertir en
 * la consulta con `::int`, y esto queda como red de seguridad para las
 * consultas crudas que se escriban después.
 *
 * Nota: por encima de 2^53 la conversión pierde precisión. Para conteos e
 * identificadores uuid no es un problema; si algún día se guardan enteros
 * mayores, hay que devolverlos como texto.
 */
(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

/**
 * Una promesa rechazada sin `catch` no debe dejar el proceso a medias: se
 * registra y se sigue. Una excepción de verdad no capturada sí termina el
 * proceso (con código 1) para que el bucle de `run-api.ps1` lo relance limpio
 * en vez de quedar un servidor zombi que acepta conexiones y no responde.
 */
process.on('unhandledRejection', (motivo) => {
  console.error('[unhandledRejection]', motivo instanceof Error ? motivo.stack : motivo);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err instanceof Error ? err.stack : err);
  process.exit(1);
});

async function bootstrap() {
  // `bodyParser: false` para registrar el parser a mano con un límite EXPLÍCITO.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });

  /*
   * Límite del cuerpo. Las subidas de SGI, plantillas y logo viajan en base64
   * dentro del JSON (un PDF de 20 MB ocupa ~27 MB en base64). Sin esta línea
   * Nest aplica el 100 kB por defecto de Express y TODA subida real revienta
   * con 413 antes de llegar al controlador. El tope de 28 MB también acota un
   * cuerpo abusivo.
   */
  app.use(json({ limit: '28mb' }));
  app.use(urlencoded({ extended: true, limit: '2mb' }));

  /*
   * La app está detrás del proxy de Vite (mismo equipo), así que sin esto
   * `req.ip` sería siempre 127.0.0.1: el freno por IP del login no serviría y
   * la bitácora registraría loopback en cada fila. Se confía en la cabecera
   * X-Forwarded-For SOLO cuando el salto inmediato es loopback (imposible de
   * falsificar desde la red).
   */
  app.set('trust proxy', 'loopback');

  // Cabeceras de seguridad. CSP estricta: sin inline scripts, sin eval.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", process.env.S3_ENDPOINT ?? ''],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(cookieParser());

  // Freno global por IP (además del de login): 600 peticiones por minuto.
  // ponytail: en memoria y por proceso; basta con una sola API.
  const golpes = new Map<string, { n: number; hasta: number }>();
  app.use((req: any, res: any, next: any) => {
    const ahora = Date.now();
    const g = golpes.get(req.ip);
    if (!g || g.hasta < ahora) golpes.set(req.ip, { n: 1, hasta: ahora + 60_000 });
    else if (++g.n > 600) return res.status(429).json({ code: 'demasiadas_peticiones', detail: 'Demasiadas peticiones. Espera un minuto.' });
    if (golpes.size > 5000) for (const [k, v] of golpes) if (v.hasta < ahora) golpes.delete(k);
    next();
  });

  // El refresh vive en cookie httpOnly; CORS con credenciales solo para el
  // origen del frontend, nunca '*'.
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:8000', credentials: true });

  app.useGlobalFilters(new ErroresFilter());
  app.useGlobalInterceptors(new TimeoutInterceptor());

  const puerto = Number(process.env.PORT ?? 3000);
  await app.listen(puerto, process.env.API_HOST ?? '127.0.0.1'); // solo este equipo; API_HOST=0.0.0.0 para abrirla
  console.log(`API ENGUARDIA escuchando en http://localhost:${puerto}`);
}

bootstrap().catch((e) => {
  console.error('[bootstrap] no se pudo iniciar la API', e);
  process.exit(1);
});
