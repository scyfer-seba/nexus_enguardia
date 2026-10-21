import { Inject, Injectable } from '@nestjs/common';
import { REGLA_LEGAL_REPO, type ReglaLegalRepositorio } from '../domain/puertos';
import { resolverRegla, type ErrorMotorLegal } from '../domain/motor-legal';
import { contextoActual } from '../../../common/tenant/contexto';

const DETALLE: Record<ErrorMotorLegal, string> = {
  SIN_REGLA_APLICABLE: 'No hay ninguna regla cargada para ese código y esa fecha.',
  REGLA_CADUCA_SIN_SUCESORA: 'La regla vigente caducó y nadie cargó la que la sucede. Es un fallo operativo grave.',
  REGLA_SIN_APROBAR: 'La regla que aplica todavía no fue aprobada por la asesoría jurídica.',
};

/**
 * Resuelve un valor normativo por fecha. El módulo `generador` lo consume para
 * congelar qué versión de cada regla legal se usó al emitir un documento.
 */
@Injectable()
export class ResolverReglaUseCase {
  constructor(@Inject(REGLA_LEGAL_REPO) private readonly repo: ReglaLegalRepositorio) {}

  async ejecutar(codigo: string, fecha: Date) {
    const { tenantId } = contextoActual();
    const reglas = await this.repo.porCodigo(codigo);
    const r = resolverRegla(reglas, codigo, fecha, tenantId);

    if (!r.ok) {
      return { resuelto: false as const, codigo, fecha, error: r.error, detalle: DETALLE[r.error] };
    }
    return {
      resuelto: true as const,
      codigo,
      fecha,
      reglaId: r.valor.id,
      origen: r.valor.tenantId === null ? 'sistema' : 'tenant',
      valor: r.valor.valor,
      vigenteDesde: r.valor.vigenteDesde,
      vigenteHasta: r.valor.vigenteHasta,
      referenciaLegal: r.valor.referenciaLegal,
    };
  }
}
