import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENTO_REPO, type DocumentoRepositorio } from '../domain/puertos';
import type { ListarDocumentosDTO } from '../../../../packages/domain/documentos.schema';

const ESTADO_LEGIBLE: Record<string, string> = {
  PERMANENTE: 'Sin vencimiento',
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  CRITICO: 'Crítico',
  VENCE_HOY: 'Vence hoy',
  VENCIDO: 'Vencido',
};

/**
 * Exportación del control documental a CSV.
 *
 * Dos decisiones pensadas para quien lo abrirá, que es alguien de RR.HH. con
 * Excel en español:
 *   · separador `;`, porque Excel en configuración regional chilena usa la
 *     coma como separador decimal y con `,` deja todo en una sola columna;
 *   · BOM al inicio, o los apellidos con tilde y la ñ salen corruptos.
 */
@Injectable()
export class ExportarDocumentosUseCase {
  constructor(@Inject(DOCUMENTO_REPO) private readonly repo: DocumentoRepositorio) {}

  async ejecutar(filtro: ListarDocumentosDTO): Promise<string> {
    const { filas } = await this.repo.listar({ ...filtro, limite: 2000 });

    const cabecera = [
      'RUT', 'Trabajador', 'Instalación', 'Documento', 'Categoría',
      'Emisión', 'Vencimiento', 'Días restantes', 'Estado', 'Versión', 'Responsable',
    ];

    const lineas = filas.map((f) =>
      [
        f.trabajador.rut,
        `${f.trabajador.nombres} ${f.trabajador.apellidos}`,
        f.trabajador.instalacion ?? '',
        f.tipo.nombre,
        f.tipo.categoria,
        fecha(f.fechaEmision),
        fecha(f.fechaVencimiento),
        f.diasRestantes ?? '',
        ESTADO_LEGIBLE[f.estado] ?? f.estado,
        f.versionActual,
        f.responsable ?? '',
      ].map(csv).join(';'),
    );

    return '\uFEFF' + [cabecera.join(';'), ...lineas].join('\r\n');
  }
}

const fecha = (d: Date | null) => (d ? new Date(d).toLocaleDateString('es-CL') : '');

/**
 * Escapado de CSV. El prefijo con comilla simple en `=+-@` evita la inyección
 * de fórmulas: un nombre que empiece con `=` sería ejecutado por Excel al
 * abrir el archivo.
 */
const csv = (v: unknown) => {
  const s = String(v ?? '');
  const seguro = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
};
