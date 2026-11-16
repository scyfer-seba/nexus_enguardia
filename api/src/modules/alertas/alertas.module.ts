import { Logger, Module } from '@nestjs/common';
import { EvaluarVencimientosUseCase } from './application/evaluar-vencimientos.use-case';
import { ProgramadorAlertas } from './application/programador-alertas';
import { GenerarExigenciasPeriodoUseCase } from './application/generar-exigencias-periodo.use-case';
import { CorreoConsola } from './infrastructure/correo.consola';
import { CorreoSmtp } from './infrastructure/correo.smtp';
import { CORREO } from './domain/puertos';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Avisos preventivos de vencimiento por correo (un correo por documento).
 *
 * El transporte se elige por configuración, no por entorno: con SMTP_URL se
 * envía de verdad; sin ella, el aviso queda escrito en el registro y nadie
 * recibe nada (la pantalla Configuración → Notificaciones lo dice). La
 * evaluación la programa `ProgramadorAlertas` dentro de la propia API y la
 * activación, los destinatarios y la prueba se manejan desde esa pantalla.
 */
@Module({
  providers: [
    PrismaService,
    EvaluarVencimientosUseCase,
    GenerarExigenciasPeriodoUseCase,
    ProgramadorAlertas,
    {
      provide: CORREO,
      useFactory: () => {
        const log = new Logger('Alertas');
        if (process.env.SMTP_URL) {
          // Un SMTP_URL mal escrito no debe tumbar la API entera: se avisa y se sigue sin envío.
          try { return new CorreoSmtp(); } catch (e: any) {
            log.error(`SMTP_URL inválida (${e?.message ?? e}): los avisos por correo NO se enviarán hasta corregirla.`);
            return new CorreoConsola();
          }
        }
        log.warn('SMTP_URL no está definida: los avisos por correo se escribirán en el registro y NADIE los recibirá.');
        return new CorreoConsola();
      },
    },
  ],
  exports: [EvaluarVencimientosUseCase, CORREO],
})
export class AlertasModule {}
