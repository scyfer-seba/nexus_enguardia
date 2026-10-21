import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { GENERADO_REPO, ALMACEN_DOCX, type GeneratedDocumentRepositorio, type AlmacenDocx } from '../domain/puertos';
import { ErrorDominio } from '../../documentos/domain/documento';
import { contextoActual } from '../../../common/tenant/contexto';

/**
 * Emisión de un documento generado. Es un paso aparte de la generación y con
 * permiso propio (GEN_EMITIR): un borrador que requiere revisión humana o al
 * que le faltan variables obligatorias no se puede emitir automáticamente.
 *
 * NOTA (ver plan, desviación 3): el prompt pide que GEN_EMITIR exija "MFA
 * reciente, igual que DOC_DESCARGAR". El proyecto base no tiene ningún
 * mecanismo de MFA reciente —`permisos.guard.ts` es un chequeo plano y
 * DOC_DESCARGAR es un `@Requiere` normal—, así que aquí se modela igual: un
 * permiso plano. Cuando exista esa comprobación, este endpoint debe ir detrás.
 */
@Injectable()
export class EmitirUseCase {
  constructor(
    @Inject(GENERADO_REPO) private readonly generados: GeneratedDocumentRepositorio,
    @Inject(ALMACEN_DOCX) private readonly almacen: AlmacenDocx,
  ) {}

  async contenido(id: string) {
    const doc = await this.generados.porId(id);
    if (!doc?.objectKeyDocx) throw new NotFoundException({ code: 'generado_inexistente', detail: 'Ese documento generado no tiene archivo.' });
    return { buffer: await this.almacen.leer(doc.objectKeyDocx), nombre: `${id}.docx` };
  }

  async ejecutar(id: string) {
    const { usuarioId } = contextoActual();
    const doc = await this.generados.porId(id);
    if (!doc) throw new NotFoundException({ code: 'generado_inexistente', detail: 'Ese documento generado no existe.' });

    if (doc.estado === 'EMITIDO') {
      return { id, estado: 'EMITIDO', yaEmitido: true };
    }

    const flags = extraerControl(doc);
    if (!flags.puedeEmitirse) {
      throw new ErrorDominio(
        'emision_bloqueada',
        flags.requiereRevisionHumana
          ? 'El documento tiene una cláusula que exige revisión humana: no se emite automáticamente.'
          : `Faltan variables obligatorias sin resolver: ${flags.faltantes.join(', ')}.`,
      );
    }

    await this.generados.marcarEmitido(id, usuarioId);
    const url = doc.objectKeyDocx ? await this.almacen.urlDeDescarga(doc.objectKeyDocx, `${id}.docx`) : null;
    return { id, estado: 'EMITIDO', descarga: url };
  }
}

function extraerControl(doc: any): { puedeEmitirse: boolean; requiereRevisionHumana: boolean; faltantes: string[] } {
  const c = doc?.reglasAplicadas?.control ?? {};
  return {
    puedeEmitirse: !!c.puedeEmitirse,
    requiereRevisionHumana: !!c.requiereRevisionHumana,
    faltantes: Array.isArray(c.faltantes) ? c.faltantes : [],
  };
}
