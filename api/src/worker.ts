import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';
import { AppModule } from './app.module';
import { EvaluarVencimientosUseCase } from './modules/alertas/application/evaluar-vencimientos.use-case';
import { PrismaService } from './common/tenant/prisma.service';

/**
 * Proceso aparte de la API.
 *
 * Separarlo no es ceremonia: un digesto que recorre 40.000 documentos no debe
 * competir por event loop con las peticiones de RR.HH., y así se escala cada
 * uno por su cuenta.
 */
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error'] });
  const alertas = app.get(EvaluarVencimientosUseCase);
  const prisma = app.get(PrismaService);

  // 1. Consumidor de eventos de dominio.
  new Worker(
    'eventos-dominio',
    async (job) => {
      console.log(`[evento] ${job.name}`, job.data);
      // Aquí se enganchan antivirus, OCR o notificaciones en tiempo real.
    },
    { connection: { url: process.env.REDIS_URL! } },
  );

  // 2. Evaluación de vencimientos. En producción va como job repetible de
  //    BullMQ a las 07:00; en local corre al arrancar y luego cada hora, para
  //    poder verlo funcionar sin esperar al día siguiente.
  const evaluar = async () => {
    const tenants = await prisma.tenant.findMany({ where: { activo: true } });
    for (const t of tenants) {
      const r = await alertas.ejecutar(t.id);
      console.log(`[alertas] ${t.nombre}: ${r.enviados} avisos enviados, ${r.descartados} descartados`);
    }
  };

  await evaluar();
  setInterval(evaluar, 60 * 60_000);
  console.log('Worker ENGUARDIA en marcha. Ctrl+C para detener.');
}
main();
