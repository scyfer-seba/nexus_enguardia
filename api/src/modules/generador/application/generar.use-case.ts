import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PLANTILLA_REPO, GENERADO_REPO, ALMACEN_DOCX, type PlantillaRepositorio, type GeneratedDocumentRepositorio, type AlmacenDocx } from '../domain/puertos';
import { resolverVariables, evaluarGeneracion, type DeclaracionVariable } from '../domain/generacion';
import { rellenarDocx } from '../infrastructure/docx.adapter';
import { ResolverReglaUseCase } from '../../motor-legal/application/resolver.use-case';
import { contextoActual } from '../../../common/tenant/contexto';
import type { GenerarDTO } from '../../../../packages/domain/generador.schema';

const PREFIJO_LEGAL = 'legal:';

/**
 * Rellena una plantilla .docx con los datos que YA existen en el sistema y con
 * los valores manuales que aporte el usuario. Los valores normativos se
 * resuelven contra el motor legal y se **congelan** en el documento: cambiar
 * la plantilla o la regla después no altera un documento ya generado.
 */
@Injectable()
export class GenerarUseCase {
  constructor(
    @Inject(PLANTILLA_REPO) private readonly plantillas: PlantillaRepositorio,
    @Inject(GENERADO_REPO) private readonly generados: GeneratedDocumentRepositorio,
    @Inject(ALMACEN_DOCX) private readonly almacen: AlmacenDocx,
    private readonly resolver: ResolverReglaUseCase,
  ) {}

  async ejecutar(dto: GenerarDTO) {
    const { tenantId } = contextoActual();

    const version = await this.plantillas.versionPorId(dto.templateVersionId);
    if (!version) throw new NotFoundException({ code: 'version_inexistente', detail: 'Esa versión de plantilla no existe.' });
    if (!['VIGENTE', 'APROBADA'].includes(version.estado)) {
      throw new ConflictException({ code: 'version_no_publicada', detail: `La versión está en ${version.estado}; no se puede generar con ella.` });
    }

    const datosSistema = await this.generados.datosTrabajador(dto.trabajadorId);
    if (!datosSistema) throw new NotFoundException({ code: 'trabajador_inexistente', detail: 'El trabajador no existe.' });

    // Resolución de valores normativos: cada variable de sistema cuya `fuente`
    // empieza por `legal:` se resuelve contra el motor legal y se registra qué
    // versión de regla se usó.
    const hoy = new Date();
    const reglasAplicadas: { codigo: string; reglaId?: string; valor?: unknown; error?: string }[] = [];
    const legalPorClave: Record<string, unknown> = {};
    const declaradas: DeclaracionVariable[] = version.variables.map((v) => ({ ...v }));

    for (const d of declaradas) {
      if (d.origen === 'sistema' && d.fuente?.startsWith(PREFIJO_LEGAL)) {
        const codigo = d.fuente.slice(PREFIJO_LEGAL.length);
        const r = await this.resolver.ejecutar(codigo, hoy);
        if (r.resuelto) {
          legalPorClave[d.clave] = typeof r.valor === 'object' ? JSON.stringify(r.valor) : String(r.valor);
          reglasAplicadas.push({ codigo, reglaId: r.reglaId, valor: r.valor });
        } else {
          reglasAplicadas.push({ codigo, error: r.error });
        }
        d.fuente = `__legal.${d.clave}`;
      }
    }

    const resolucion = resolverVariables(
      declaradas,
      { ...datosSistema, __legal: legalPorClave },
      dto.datosManuales,
    );
    const control = evaluarGeneracion(resolucion, dto.permitirSinResolver); // lanza si faltan obligatorias sin permiso

    const plantillaBuf = await this.almacen.leer(version.objectKeyDocx);
    const docxFinal = rellenarDocx(plantillaBuf, resolucion.valores);

    const id = randomUUID();
    const clave = `${tenantId}/generados/${id}.docx`;
    await this.almacen.guardar(clave, docxFinal);

    await this.generados.crear({
      id,
      templateVersionId: version.id,
      trabajadorId: dto.trabajadorId,
      datosUsados: resolucion.valores,
      reglasAplicadas: {
        reglas: reglasAplicadas,
        control: {
          puedeEmitirse: control.puedeEmitirse,
          requiereRevisionHumana: resolucion.requiereRevisionHumana,
          faltantes: resolucion.faltantesObligatorias,
        },
      },
      estado: 'BORRADOR',
      objectKeyDocx: clave,
    });

    return {
      id,
      estado: 'BORRADOR',
      plantilla: version.plantilla,
      puedeEmitirse: control.puedeEmitirse,
      requiereRevisionHumana: resolucion.requiereRevisionHumana,
      faltantesObligatorias: resolucion.faltantesObligatorias,
      variables: resolucion.detalle,
      reglasAplicadas,
    };
  }
}
