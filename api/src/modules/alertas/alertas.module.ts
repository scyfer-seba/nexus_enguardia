import { Logger, Module } from '@nestjs/common';
import { EvaluarVencimientosUseCase } from './application/evaluar-vencimientos.use-case';
import { CorreoConsola } from './infrastructure/correo.consola';
import { CorreoSmtp } from './infrastructure/correo.smtp';
import { CORREO } from './domain/puertos';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * El transporte de correo se elige por configuracion, no por entorno.
 *
 * Atarlo a NODE_ENV era tentador, pero significa que no se puede probar la
 * entregabilidad real desde una maquina de desarrollo, que es exactamente
 * cuando hay que probarla. Con SMTP_URL definida se envia de verdad; sin ella,
 * se imprime en consola. Un despliegue de produccion sin SMTP_URL arranca y
 * funciona, pero deja constancia en el registro de que nadie recibira nada.
 */
@Module({
  // Sin controlador: el envío de digestos por correo se retiró (no hay servicio
  // de email). La evaluación de vencimientos la dispara el worker y alimenta el
  // panel. `EvaluarVencimientosUseCase` se exporta para el worker.
  providers: [
    PrismaService,
    EvaluarVencimientosUseCase,
    {
      provide: CORREO,
      useFactory: () => {
        if (process.env.SMTP_URL) return new CorreoSmtp();
        if (process.env.NODE_ENV === 'production') {
          new Logger('Alertas').warn(
            'SMTP_URL no esta definida: los digestos se escribiran en la consola y NADIE recibira las alertas de vencimiento.',
          );
        }
        return new CorreoConsola();
      },
    },
  ],
  exports: [EvaluarVencimientosUseCase],
})
export class AlertasModule {}
