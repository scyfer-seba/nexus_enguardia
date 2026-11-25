import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaService } from './common/tenant/prisma.service';
import { SesionMiddleware } from './common/auth/sesion.middleware';
import { AuthController } from './common/auth/auth.controller';
import { AuthService } from './common/auth/auth.service';
import { AuditoriaInterceptor } from './common/auditoria/auditoria.interceptor';
import { SaludController } from './common/http/salud.controller';
import { DocumentosModule } from './modules/documentos/documentos.module';
import { AlertasModule } from './modules/alertas/alertas.module';
import { CatalogosModule } from './modules/catalogos/catalogos.module';
import { PersonalModule } from './modules/personal/personal.module';
import { PanelModule } from './modules/panel/panel.module';
import { AdministracionModule } from './modules/administracion/administracion.module';
import { SgiModule } from './modules/sistema-gestion/sgi.module';
import { AuditoriasModule } from './modules/auditorias/auditorias.module';
import { GeneradorModule } from './modules/generador/generador.module';
import { ReportesModule } from './modules/reportes/reportes.module';
import { LiquidacionesModule } from './modules/liquidaciones/liquidaciones.module';
import { EnviosModule } from './modules/envios/envios.module';
import { ContratacionModule } from './modules/contratacion/contratacion.module';
import { LicenciasModule } from './modules/licencias/licencias.module';
import { ClasificarModule } from './modules/clasificar/clasificar.module';

@Module({
  imports: [
    DocumentosModule,
    AlertasModule,
    CatalogosModule,
    PersonalModule,
    PanelModule,
    AdministracionModule,
    SgiModule,
    AuditoriasModule,
    // MotorLegalModule ya no se importa acá: no tiene controlador propio
    // (se quitó, nadie lo llamaba — ver GUARDIA-CORE.md). Sigue vivo solo
    // como motor interno de GeneradorModule, que lo importa directo.
    GeneradorModule,
    ReportesModule,
    LiquidacionesModule,
    EnviosModule,
    ContratacionModule,
    LicenciasModule,
    ClasificarModule,
    // RetencionModule: eliminado por completo (backend + permisos + tablas),
    // ver GUARDIA-CORE.md ronda 16 sep.
  ],
  controllers: [AuthController, SaludController],
  providers: [
    PrismaService,
    AuthService,
    { provide: APP_INTERCEPTOR, useClass: AuditoriaInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Todo pasa por el middleware de sesion salvo login y salud: sin contexto
    // de tenant no hay consulta posible, porque RLS devolveria cero filas.
    consumer
      .apply(SesionMiddleware)
      .exclude('v1/auth/(.*)', 'salud')
      .forRoutes('*');
  }
}
