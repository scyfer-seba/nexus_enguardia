import { PERMISOS } from '../../../../packages/domain/documentos.schema';
import type { TipoColumna } from './exportar';

/**
 * Motor declarativo de reportes: los reportes son DATOS, no código. Alta de un
 * reporte = una entrada más en esta lista. Dos reportes sobre la misma
 * `entidad` comparten el mismo lector de datos (ver ejecutar-reporte.use-case);
 * solo una entidad nueva necesita un lector nuevo.
 */

export interface ColumnaReporte {
  clave: string;
  etiqueta: string;
  tipo: TipoColumna;
  totaliza?: 'suma' | 'conteo';
}

export interface FiltroReporte {
  clave: string;
  etiqueta: string;
  tipo: 'texto' | 'seleccion' | 'fecha' | 'numero';
  opciones?: { valor: string; etiqueta: string }[];
}

export interface DefinicionReporte {
  codigo: string;
  nombre: string;
  entidad: string;
  permiso: string;
  columnas: ColumnaReporte[];
  filtros: FiltroReporte[];
}

export const REPORTES: DefinicionReporte[] = [
  {
    // Conservación (Ley 21.719: no guardar datos más de lo necesario). La documentación laboral se conserva al
    // menos 5 años desde el término (prescripción, art. 510 CT). Solo informa: decidir qué hacer es de la empresa.
    codigo: 'CONSERVACION',
    nombre: 'Desvinculados con término hace más de 5 años',
    entidad: 'conservacion',
    permiso: PERMISOS.REPORTE_VER,
    columnas: [
      { clave: 'rut', etiqueta: 'RUT', tipo: 'rut' },
      { clave: 'nombre', etiqueta: 'Trabajador', tipo: 'texto' },
      { clave: 'termino', etiqueta: 'Término', tipo: 'fecha' },
      { clave: 'documentos', etiqueta: 'Documentos', tipo: 'numero', totaliza: 'suma' },
    ],
    filtros: [],
  },
  {
    codigo: 'PERSONAL_ACTIVO',
    nombre: 'Personal activo',
    entidad: 'trabajadores',
    permiso: PERMISOS.REPORTE_VER,
    columnas: [
      { clave: 'rut', etiqueta: 'RUT', tipo: 'rut' },
      { clave: 'nombre', etiqueta: 'Trabajador', tipo: 'texto' },
      { clave: 'cargo', etiqueta: 'Cargo', tipo: 'texto' },
      { clave: 'instalacion', etiqueta: 'Instalación', tipo: 'texto' },
      { clave: 'docsVencidos', etiqueta: 'Vencidos', tipo: 'numero', totaliza: 'suma' },
      { clave: 'docsProximos', etiqueta: 'Por vencer', tipo: 'numero', totaliza: 'suma' },
    ],
    filtros: [
      {
        clave: 'estado',
        etiqueta: 'Estado',
        tipo: 'seleccion',
        opciones: [
          { valor: 'ACTIVO', etiqueta: 'Activo' },
          { valor: 'LICENCIA', etiqueta: 'Licencia médica' },
          { valor: 'FINIQUITADO', etiqueta: 'Finiquitado' },
        ],
      },
    ],
  },
  {
    codigo: 'DOCS_POR_VENCER',
    nombre: 'Documentos por vencer',
    entidad: 'documentos',
    permiso: PERMISOS.REPORTE_VER,
    columnas: [
      { clave: 'trabajador', etiqueta: 'Trabajador', tipo: 'texto' },
      { clave: 'tipo', etiqueta: 'Tipo', tipo: 'texto' },
      { clave: 'estado', etiqueta: 'Estado', tipo: 'texto' },
      { clave: 'vencimiento', etiqueta: 'Vence', tipo: 'fecha' },
      { clave: 'diasRestantes', etiqueta: 'Días', tipo: 'numero' },
      { clave: 'responsable', etiqueta: 'Responsable', tipo: 'texto' },
    ],
    filtros: [
      { clave: 'dias', etiqueta: 'Ventana (días)', tipo: 'numero' },
    ],
  },
  {
    codigo: 'SGI_VIGENTES',
    nombre: 'Documentos SGI vigentes',
    entidad: 'sgi',
    permiso: PERMISOS.REPORTE_VER,
    columnas: [
      { clave: 'codigo', etiqueta: 'Código', tipo: 'texto' },
      { clave: 'titulo', etiqueta: 'Título', tipo: 'texto' },
      { clave: 'proceso', etiqueta: 'Proceso', tipo: 'texto' },
      { clave: 'version', etiqueta: 'Versión', tipo: 'texto' },
      { clave: 'fechaRevision', etiqueta: 'Próxima revisión', tipo: 'fecha' },
    ],
    filtros: [],
  },
  {
    codigo: 'AUDITORIAS_ABIERTAS',
    nombre: 'Auditorías abiertas',
    entidad: 'auditorias',
    permiso: PERMISOS.REPORTE_VER,
    columnas: [
      { clave: 'codigo', etiqueta: 'Código', tipo: 'texto' },
      { clave: 'nombre', etiqueta: 'Auditoría', tipo: 'texto' },
      { clave: 'tipo', etiqueta: 'Tipo', tipo: 'texto' },
      { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha' },
      { clave: 'requisitos', etiqueta: 'Requisitos', tipo: 'numero', totaliza: 'suma' },
    ],
    filtros: [],
  },
];

export const reportePorCodigo = (codigo: string): DefinicionReporte | undefined =>
  REPORTES.find((r) => r.codigo === codigo);
