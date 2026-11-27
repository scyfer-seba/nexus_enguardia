import { Body, Controller, Get, Inject, Post, Put, Res, UseGuards, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { enviarInline } from '../../common/http/enviar-inline';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { configuracionSchema } from '../../../packages/domain/administracion.schema';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { PrismaService } from '../../common/tenant/prisma.service';
import { contextoActual } from '../../common/tenant/contexto';
import { CORREO, type EnvioCorreo } from '../alertas/domain/puertos';
import { leerConfigAlertas } from '../alertas/application/evaluar-vencimientos.use-case';

const alertasSchema = z.object({
  activo: z.boolean(),
  destinatarios: z.array(z.string().trim().toLowerCase().email('Correo inválido')).max(20, 'Máximo 20 destinatarios')
    .transform((l) => [...new Set(l)]),
});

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
  constructor(private readonly prisma: PrismaService, @Inject(CORREO) private readonly correo: EnvioCorreo) {}

  /** Nombre y logo del cliente para la marca de la interfaz: lo ve cualquier usuario con sesión. */
  @Get('cliente')
  async cliente() {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { nombre: true, config: true } });
    const cfg = (t?.config ?? {}) as any;
    return { nombre: cfg.empresa?.nombre ?? t?.nombre ?? '', tieneLogo: !!cfg.logo?.base64 };
  }

  /** La imagen del logo, para un <img>. Mismo alcance que `cliente`. */
  @Get('logo')
  async logo(@Res() res: Response) {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const logo = ((t?.config ?? {}) as any).logo;
    if (!logo?.base64) throw new NotFoundException({ code: 'sin_logo', detail: 'No hay logo cargado.' });
    enviarInline(res, Buffer.from(logo.base64, 'base64'), logo.mime, 'logo-cliente');
  }


  /** Avisos preventivos por correo: estado, destinatarios y qué tan activo está el envío. */
  @Get('alertas')
  @Requiere(PERMISOS.ADM_CONFIG)
  async leerAlertas() {
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const cfg = leerConfigAlertas(t?.config);
    const hace30 = new Date(Date.now() - 30 * 86_400_000);
    const [ultimo, enviados30d] = await this.prisma.enTenant((tx) =>
      Promise.all([
        tx.alerta.aggregate({ where: { estado: 'ENVIADA' }, _max: { enviadaAt: true } }),
        tx.alerta.count({ where: { estado: 'ENVIADA', enviadaAt: { gte: hace30 } } }),
      ]),
    );
    return {
      ...cfg,
      smtpConfigurado: !!process.env.SMTP_URL,
      desde: process.env.CORREO_DESDE ?? null,
      ultimoEnvio: ultimo._max.enviadaAt,
      enviados30d,
    };
  }

  @Put('alertas')
  @Requiere(PERMISOS.ADM_CONFIG)
  async guardarAlertas(@Body(new ZodPipe(alertasSchema)) dto: any) {
    const { tenantId } = contextoActual();
    const actual = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const previo = (actual?.config ?? {}) as any;
    await this.prisma.tenant.update({
      where: { id: tenantId },
      // Al pasar de apagado a encendido se anota el momento: solo salen avisos de ahí en adelante, no lo acumulado.
      data: { config: { ...previo, alertas: { activo: dto.activo, destinatarios: dto.destinatarios,
        activoDesde: dto.activo ? (previo.alertas?.activo ? previo.alertas?.activoDesde ?? new Date().toISOString() : new Date().toISOString()) : null } } as Prisma.InputJsonObject },
    });
    return this.leerAlertas();
  }

  /** Manda un correo de prueba a los destinatarios guardados: comprueba servidor, remitente y bandeja. */
  @Post('alertas/prueba')
  @Requiere(PERMISOS.ADM_CONFIG)
  async probarAlertas() {
    if (!process.env.SMTP_URL) {
      throw new ConflictException({ code: 'sin_smtp', detail: 'Falta configurar el servidor de correo (SMTP_URL en api/.env).' });
    }
    const { tenantId } = contextoActual();
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const { destinatarios } = leerConfigAlertas(t?.config);
    if (destinatarios.length === 0) {
      throw new ConflictException({ code: 'sin_destinatarios', detail: 'Agrega y guarda al menos un destinatario antes de probar.' });
    }
    try {
      await this.correo.enviarPrueba(destinatarios, tenantId);
    } catch (e: any) {
      throw new ConflictException({ code: 'envio_fallido', detail: `El servidor de correo rechazó el envío: ${e?.message ?? e}` });
    }
    return { ok: true, enviadoA: destinatarios };
  }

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
