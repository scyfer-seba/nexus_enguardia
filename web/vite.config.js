import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Escucha en todas las interfaces para que otros equipos de la red local
    // entren por http://<IP-LAN>:5173. Es un servidor de desarrollo: úsalo
    // solo en redes de confianza (la cookie de sesión viaja sin cifrar).
    host: true,
    // El frontend llama a /api/... y Vite lo reenvía a la API. Así el
    // navegador ve un solo origen: sin CORS y con las cookies de sesión
    // viajando igual que en producción detrás de un proxy.
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
        // Si la API se cuelga, el navegador recibe un 504 a los 35 s en vez de
        // esperar indefinidamente (algo por encima del timeout de 30 s de la API).
        timeout: 35_000,
        proxyTimeout: 35_000,
        // Reenvía la IP real del equipo a la API (si no, todo llega como
        // 127.0.0.1 y la bitácora y el freno de login por IP pierden sentido).
        // `xfwd:true` no siempre lo aplica en Vite; se fuerza aquí. La API solo
        // confía en esta cabecera cuando el salto viene de loopback.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const ip = req.socket?.remoteAddress;
            if (ip) proxyReq.setHeader('x-forwarded-for', ip);
          });
        },
      },
      // Los archivos se suben/descargan directo al almacen con una URL firmada.
      // Se reenvia por aqui (mismo origen que la app) para no tener que exponer
      // MinIO ni configurar CORS. `changeOrigin: false` conserva el Host, que es
      // parte de la firma S3: la API firma con S3_ENDPOINT_PUBLICO = este origen.
      '/enguardia-documentos': {
        target: 'http://localhost:9000',
        changeOrigin: false,
        timeout: 60_000,
        proxyTimeout: 60_000,
      },
    },
  },
});
