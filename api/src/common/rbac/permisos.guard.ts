import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Permiso } from '../../../packages/domain/documentos.schema';
import { contextoActual } from '../tenant/contexto';

export const REQUIERE_PERMISO = 'requiere_permiso';

/** Decorador declarativo: el permiso queda junto al endpoint que protege. */
export const Requiere = (...permisos: Permiso[]) => SetMetadata(REQUIERE_PERMISO, permisos);

/**
 * La autorización se resuelve aquí, en el servidor. El frontend oculta
 * acciones por comodidad visual, nunca por seguridad: quien llame al endpoint
 * a mano recibe 403 igual.
 */
@Injectable()
export class PermisosGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const requeridos = this.reflector.getAllAndOverride<Permiso[]>(REQUIERE_PERMISO, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!requeridos?.length) return true;

    const { permisos } = contextoActual();
    const faltante = requeridos.find((p) => !permisos.has(p));
    if (faltante) {
      throw new ForbiddenException({
        code: 'permiso_insuficiente',
        detail: `Tu rol no incluye el permiso ${faltante}.`,
      });
    }
    return true;
  }
}
