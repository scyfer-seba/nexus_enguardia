import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { EvaluarVencimientosUseCase } from './evaluar-vencimientos.use-case';
import { GenerarExigenciasPeriodoUseCase } from './generar-exigencias-periodo.use-case';
import { AvisarLicenciasUseCase } from './avisar-licencias.use-case';

/** Los avisos salen en horario de oficina: ni de madrugada ni de noche. */
export const DESDE_HORA = 8;
export const HASTA_HORA = 18;
export const CADA_MS = 30 * 60_000;

/**
 * Programa la evaluación dentro de la propia API. No hace falta un worker ni
 * Redis: la API vive las 24 h bajo el bucle de arranque, y la evaluación es
 * idempotente (cada alerta se marca al enviarse), así que reiniciar la API o
 * correr dos veces no duplica correos. Si el equipo estaba apagado a las 8,
 * los avisos salen en la primera pasada después de encenderlo.
 *
 * Se puede apagar con `ALERTAS_PROGRAMADAS=no` en el entorno.
 */
@Injectable()
export class ProgramadorAlertas implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ProgramadorAlertas.name);
  private temporizador?: NodeJS.Timeout;
  private inicial?: NodeJS.Timeout;
  private corriendo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly evaluar: EvaluarVencimientosUseCase,
    private readonly exigencias: GenerarExigenciasPeriodoUseCase,
    private readonly licencias: AvisarLicenciasUseCase,
  ) {}

  onModuleInit() {
    if (process.env.ALERTAS_PROGRAMADAS === 'no') return;
    this.inicial = setTimeout(() => void this.pasada(), 90_000); // deja que la API termine de arrancar
    this.temporizador = setInterval(() => void this.pasada(), CADA_MS);
  }

  onModuleDestroy() {
    clearTimeout(this.inicial);
    clearInterval(this.temporizador);
  }

  private async generarExigencias() {
    try {
      const tenants = await this.prisma.tenant.findMany({ where: { activo: true }, select: { id: true } });
      for (const t of tenants) {
        await this.exigencias.ejecutar(t.id);
        await this.licencias.sincronizarEstados(t.id);
      }
    } catch (e: any) {
      this.log.error(`Falló la generación de exigencias por período: ${e?.message ?? e}`);
    }
  }

  private horaChile() {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', hour12: false }).format(new Date())) % 24;
  }

  async pasada() {
    // Las exigencias mensuales no mandan correo: se generan a cualquier hora, aunque los avisos estén apagados.
    await this.generarExigencias();
    const h = this.horaChile();
    if (this.corriendo || h < DESDE_HORA || h >= HASTA_HORA) return;
    this.corriendo = true;
    try {
      const tenants = await this.prisma.tenant.findMany({ where: { activo: true }, select: { id: true } });
      for (const t of tenants) {
        await this.licencias.ejecutar(t.id); // independiente del interruptor de avisos de vencimiento
        await this.evaluar.ejecutar(t.id);
      }
    } catch (e: any) {
      this.log.error(`Falló la evaluación de alertas: ${e?.message ?? e}`);
    } finally {
      this.corriendo = false;
    }
  }
}
