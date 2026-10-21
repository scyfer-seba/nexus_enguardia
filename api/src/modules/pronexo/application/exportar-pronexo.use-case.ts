import { Inject, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { PRONEXO_REPO, type FilaPronexo, type PronexoRepositorio } from '../domain/puertos';
import { CATEGORIA_PREVENCION } from '../infrastructure/prisma-pronexo.repository';

const ROJO_MARCA = 'FFD8232A';
const NEGRO_MARCA = 'FF0B0B0C';
const ESTADO_LEGIBLE: Record<string, string> = {
  PENDIENTE: 'PENDIENTE',
  EN_REVISION: 'EN REVISIÓN',
  CARGADO: 'CARGADO',
};

/**
 * Reporte de pendientes en el mismo formato que REPORTE.xlsx: una portada de
 * indicadores y una hoja por categoría, con la marca roja/negra del resto de
 * la aplicación.
 */
@Injectable()
export class ExportarPronexoUseCase {
  constructor(@Inject(PRONEXO_REPO) private readonly repo: PronexoRepositorio) {}

  async ejecutar(): Promise<ExcelJS.Buffer> {
    const [filas, resumen] = await Promise.all([this.repo.listar({ soloPendientes: true } as any), this.repo.resumen()]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ENGUARDIA';
    wb.created = new Date();

    this.hojaResumen(wb, resumen);
    this.hojaCategoria(wb, 'RRHH', filas.filter((f) => f.categoria !== CATEGORIA_PREVENCION));
    this.hojaCategoria(wb, CATEGORIA_PREVENCION, filas.filter((f) => f.categoria === CATEGORIA_PREVENCION));

    return wb.xlsx.writeBuffer();
  }

  private hojaResumen(wb: ExcelJS.Workbook, r: Awaited<ReturnType<PronexoRepositorio['resumen']>>) {
    const hoja = wb.addWorksheet('Resumen Ejecutivo');
    hoja.columns = [{ width: 42 }, { width: 14 }];

    const titulo = hoja.addRow(['REPORTE DE GESTIÓN DOCUMENTAL — PRONEXO']);
    titulo.font = { bold: true, size: 14, color: { argb: NEGRO_MARCA } };
    hoja.addRow([`Generado ${new Date().toLocaleDateString('es-CL')}`]);
    hoja.addRow([]);

    const cabecera = hoja.addRow(['Indicador', 'Valor']);
    cabecera.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ROJO_MARCA } };
    });

    const indicadores: [string, number][] = [
      ['Total pendientes detectados', r.totalPendientes],
      ['Pendientes Recursos Humanos', r.pendientesRRHH],
      ['Pendientes Prevención de Riesgos', r.pendientesPrevencion],
      ['Vencidos sin cargar a Pronexo', r.vencidosSinCargar],
    ];
    for (const [nombre, valor] of indicadores) {
      const fila = hoja.addRow([nombre, valor]);
      if (nombre.startsWith('Vencidos') && valor > 0) {
        fila.getCell(2).font = { bold: true, color: { argb: ROJO_MARCA } };
      }
    }
  }

  private hojaCategoria(wb: ExcelJS.Workbook, nombre: string, filas: FilaPronexo[]) {
    const hoja = wb.addWorksheet(nombre.slice(0, 31));
    hoja.columns = [
      { header: 'Persona', key: 'persona', width: 32 },
      { header: 'Documento', key: 'documento', width: 40 },
      { header: 'Fecha límite Pronexo', key: 'fechaLimite', width: 18 },
      { header: 'Estado / Observación', key: 'estado', width: 44 },
    ];
    hoja.getRow(1).eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ROJO_MARCA } };
    });

    for (const f of filas) {
      hoja.addRow({
        persona: f.persona,
        documento: f.documento,
        fechaLimite: f.fechaLimite ? new Date(f.fechaLimite).toLocaleDateString('es-CL') : '',
        estado: [ESTADO_LEGIBLE[f.estado] ?? f.estado, f.observacion].filter(Boolean).join(' — '),
      });
    }
    if (filas.length === 0) hoja.addRow({ persona: 'Sin pendientes.' });
  }
}
