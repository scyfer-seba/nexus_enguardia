import { Body, Controller, Get, Put, UseGuards, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { configuracionSchema } from '../../../packages/domain/administracion.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';

const logoSchema = z.object({
  mime: z.enum(['image/png', 'image/jpeg']),
  base64: z.string().min(1).max(4_000_000),
});

/**
 * Ajustes de la instalación.
 *
 * Viven en `tenants.config` (jsonb). Una tabla de ajustes con una fila y
 * quince columnas obliga a migrar el esquema cada vez que aparece una política
 * nueva; el jsonb valida su forma en Zod y no necesita migración.
 *
 * La tabla `tenants` no tiene RLS —es la tabla que define los tenants—, así
 * que aquí se filtra explícitamente por el id del contexto. Es el único lugar
 * del sistema donde el aislamiento depende del WHERE y no de PostgreSQL.
 */
@Controller('v1/configuracion')
@UseGuards(PermisosGuard)
export class ConfiguracionController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Requiere(PERMISOS.ADM_CONFIG)
  async leer() {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { nombre: true, rut: true, logoUrl: true, config: true },
    });

    const [instalaciones, trabajadores] = await Promise.all([
      this.prisma.instalacion.count({ where: { tenantId, deletedAt: null } }),
      this.prisma.trabajador.count({ where: { tenantId, deletedAt: null, estado: { not: 'FINIQUITADO' } } }),
    ]);

    // Los valores por omisión se aplican al leer, no al guardar: un tenant
    // creado antes de que existiera una política no queda con el campo vacío.
    const guardado = (t?.config ?? {}) as any;
    return {
      empresa: {
        nombre: guardado.empresa?.nombre ?? t?.nombre ?? '',
        rut: guardado.empresa?.rut ?? t?.rut ?? '',
        giro: guardado.empresa?.giro ?? '',
        resolucionOs10: guardado.empresa?.resolucionOs10 ?? '',
        representante: guardado.empresa?.representante ?? '',
        representanteRut: guardado.empresa?.representanteRut ?? '',
      },
      // El logo (base64) no se devuelve entero en cada lectura; solo si existe.
      tieneLogo: !!guardado.logo?.base64,
      seguridad: {
        restringirIp: guardado.seguridad?.restringirIp ?? false,
        cerrarSesionInactiva: guardado.seguridad?.cerrarSesionInactiva ?? true,
        auditarDescargas: guardado.seguridad?.auditarDescargas ?? true,
      },
      resumen: { instalaciones, trabajadores },
    };
  }

  @Put()
  @Requiere(PERMISOS.ADM_CONFIG)
  async guardar(@Body(new ZodPipe(configuracionSchema)) dto: any) {
    const { tenantId } = contextoActual();
    const actual = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const previo = (actual?.config ?? {}) as any;
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        // Se conserva `logo` (y cualquier otra clave que este esquema no cubra).
        config: { ...previo, ...dto } as Prisma.InputJsonObject,
        ...(dto.empresa?.nombre ? { nombre: dto.empresa.nombre } : {}),
      },
    });
    return this.leer();
  }

  /** Logo institucional que llevan SIEMPRE los documentos generados. */
  @Put('logo')
  @Requiere(PERMISOS.ADM_CONFIG)
  async guardarLogo(@Body(new ZodPipe(logoSchema)) dto: any) {
    const { tenantId } = contextoActual();
    // Sanidad: que sea base64 decodificable y de tamaño razonable (< 2 MB).
    let bytes: Buffer;
    try {
      bytes = Buffer.from(dto.base64, 'base64');
    } catch {
      throw new BadRequestException({ code: 'logo_invalido', detail: 'El archivo no es una imagen válida.' });
    }
    if (bytes.length === 0 || bytes.length > 2_000_000) {
      throw new BadRequestException({ code: 'logo_tamano', detail: 'El logo debe pesar entre 1 byte y 2 MB.' });
    }
    const actual = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const previo = (actual?.config ?? {}) as any;
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { config: { ...previo, logo: { mime: dto.mime, base64: dto.base64 } } as Prisma.InputJsonObject },
    });
    return { ok: true, tieneLogo: true };
  }
}
