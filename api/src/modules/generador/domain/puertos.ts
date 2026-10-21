import type { DeclaracionVariable } from './generacion';

export const PLANTILLA_REPO = Symbol('PlantillaRepositorio');
export const GENERADO_REPO = Symbol('GeneratedDocumentRepositorio');
export const ALMACEN_DOCX = Symbol('AlmacenDocx');

export interface VersionPlantilla {
  id: string;
  plantillaId: string;
  version: number;
  estado: string;
  objectKeyDocx: string;
  variables: DeclaracionVariable[];
  plantilla: { id: string; codigo: string; nombre: string };
}

export interface PlantillaRepositorio {
  listar(): Promise<
    { id: string; codigo: string; nombre: string; versiones: { id: string; version: number; estado: string }[] }[]
  >;
  crear(datos: { id: string; codigo: string; nombre: string; tipoDocId: string }): Promise<void>;
  porCodigo(codigo: string): Promise<{ id: string } | null>;
  agregarVersion(datos: {
    id: string;
    plantillaId: string;
    version: number;
    objectKeyDocx: string;
    variables: DeclaracionVariable[];
  }): Promise<void>;
  siguienteVersion(plantillaId: string): Promise<number>;
  versionPorId(id: string): Promise<VersionPlantilla | null>;
}

export interface DatosGeneracion {
  trabajador: Record<string, unknown>;
}

export interface GeneratedDocumentRepositorio {
  crear(datos: {
    id: string;
    templateVersionId: string;
    trabajadorId: string;
    datosUsados: unknown;
    reglasAplicadas: unknown;
    estado: string;
    objectKeyDocx: string;
  }): Promise<void>;
  porId(id: string): Promise<{
    id: string;
    estado: string;
    objectKeyDocx: string | null;
    datosUsados: any;
    reglasAplicadas: any;
  } | null>;
  marcarEmitido(id: string, emitidoPorId: string): Promise<void>;
  listar(trabajadorId?: string): Promise<
    { id: string; estado: string; trabajadorId: string; emitidoEn: Date | null; createdAt: Date }[]
  >;
  datosTrabajador(trabajadorId: string): Promise<Record<string, unknown> | null>;
}

export interface AlmacenDocx {
  guardar(clave: string, contenido: Buffer): Promise<void>;
  leer(clave: string): Promise<Buffer>;
  urlDeDescarga(clave: string, nombreArchivo: string): Promise<string>;
}
