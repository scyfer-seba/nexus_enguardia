import { Module } from '@nestjs/common';
import { AlertasModule } from '../alertas/alertas.module';
import { RolesController } from './roles.controller';
import { UsuariosController } from './usuarios.controller';
import { OrganizacionController } from './organizacion.controller';
import { ConfiguracionController } from './configuracion.controller';
import { AlmacenamientoController } from './almacenamiento.controller';
import { CorreosController } from './correos.controller';
import { PrismaService } from '../../common/tenant/prisma.service';

/**
 * Escritura de todo lo que antes solo se podía mirar: roles, usuarios,
 * instalaciones, cargos, tipos de documento y configuración.
 */
@Module({
  imports: [AlertasModule],
  controllers: [RolesController, UsuariosController, OrganizacionController, ConfiguracionController, AlmacenamientoController, CorreosController],
  providers: [PrismaService],
})
export class AdministracionModule {}
