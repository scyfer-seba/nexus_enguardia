import { ErrorDominio } from '../../documentos/domain/documento';
import { ESTADOS_SGI, PREFIJO_TIPO, type EstadoSgi } from '../../../../packages/domain/sgi.schema';

export { ESTADOS_SGI, PREFIJO_TIPO, type EstadoSgi };

/**
 * Documento del Sistema de Gestión Integrado.
 *
 * Igual que `Documento`, no conoce Prisma ni HTTP: solo la máquina de estados
 * del SGI y las reglas que la hacen algo más que decorativa. Se prueba sin
 * infraestructura.
 *
 * El estado aquí SÍ se guarda —es una máquina de estados explícita, no un
 * valor derivable de una fecha— pero las transiciones legales y sus
 * precondiciones viven en esta clase, no en el controlador ni en la base.
 */

/**
 * Transiciones permitidas desde cada estado. Un documento aprobado que hay que
 * modificar vuelve a EN_PROCESO y pierde su aprobación (ver `transicionar`).
 */
export const TRANSICIONES: Record<EstadoSgi, EstadoSgi[]> = {
  EN_PROCESO: ['PARA_FIRMA'],
  PARA_FIRMA: ['APROBADO', 'EN_PROCESO'],
  APROBADO: ['EN_PROCESO'],
};

export class DocumentoSgi {
  private constructor(
    readonly id: string,
    readonly procesoId: string,
    readonly tipo: string,
    public codigo: string,
    public version: string,
    public titulo: string,
    public estado: EstadoSgi,
    public elaboradoPorId: string | null,
    public revisadoPorId: string | null,
    public aprobadoPorId: string | null,
    public fechaAprobacion: Date | null,
    public fechaRevision: Date | null,
    public cicloRevisionMeses: number,
    public referenciaLegal: string | null,
  ) {}

  static crear(props: {
    id: string;
    procesoId: string;
    procesoCodigo: string;
    tipo: string;
    correlativo: number;
    titulo: string;
    version?: string;
    elaboradoPorId?: string | null;
    cicloRevisionMeses?: number;
    referenciaLegal?: string | null;
  }): DocumentoSgi {
    if (!(PREFIJO_TIPO as Record<string, string>)[props.tipo]) {
      throw new ErrorDominio(
        'tipo_sgi_invalido',
        `Tipo de documento SGI desconocido: «${props.tipo}».`,
      );
    }
    if (props.cicloRevisionMeses !== undefined && props.cicloRevisionMeses < 1) {
      throw new ErrorDominio(
        'ciclo_revision_invalido',
        'El ciclo de revisión debe ser de al menos un mes.',
      );
    }
    return new DocumentoSgi(
      props.id,
      props.procesoId,
      props.tipo,
      DocumentoSgi.generarCodigo(props.tipo, props.procesoCodigo, props.correlativo),
      props.version ?? '1.0',
      props.titulo,
      'EN_PROCESO',
      props.elaboradoPorId ?? null,
      null,
      null,
      null,
      null,
      props.cicloRevisionMeses ?? 12,
      props.referenciaLegal ?? null,
    );
  }

  /** Reconstituye la entidad desde la fila persistida, sin re-validar. */
  static desde(fila: {
    id: string;
    procesoId: string;
    tipo: string;
    codigo: string;
    version: string;
    titulo: string;
    estado: string;
    elaboradoPorId: string | null;
    revisadoPorId: string | null;
    aprobadoPorId: string | null;
    fechaAprobacion: Date | null;
    fechaRevision: Date | null;
    cicloRevisionMeses: number;
    referenciaLegal: string | null;
  }): DocumentoSgi {
    return new DocumentoSgi(
      fila.id,
      fila.procesoId,
      fila.tipo,
      fila.codigo,
      fila.version,
      fila.titulo,
      fila.estado as EstadoSgi,
      fila.elaboradoPorId,
      fila.revisadoPorId,
      fila.aprobadoPorId,
      fila.fechaAprobacion,
      fila.fechaRevision,
      fila.cicloRevisionMeses,
      fila.referenciaLegal,
    );
  }

  /** `PR-SEG-001`: prefijo por tipo + código de proceso + correlativo de 3 dígitos. */
  static generarCodigo(tipo: string, procesoCodigo: string, correlativo: number): string {
    const prefijo = (PREFIJO_TIPO as Record<string, string>)[tipo];
    if (!prefijo) {
      throw new ErrorDominio('tipo_sgi_invalido', `Tipo de documento SGI desconocido: «${tipo}».`);
    }
    if (!Number.isInteger(correlativo) || correlativo < 1 || correlativo > 999) {
      throw new ErrorDominio(
        'correlativo_invalido',
        'El correlativo de un documento SGI va de 001 a 999.',
      );
    }
    return `${prefijo}-${procesoCodigo.toUpperCase()}-${String(correlativo).padStart(3, '0')}`;
  }

  /** ¿Es legal moverse a `destino` desde el estado actual? */
  puedeTransicionarA(destino: EstadoSgi): boolean {
    return TRANSICIONES[this.estado].includes(destino);
  }

  /**
   * Ejecuta una transición. `actorId` es quien la realiza; según el destino se
   * usa para registrar revisor/aprobador y para exigir la segregación de
   * funciones.
   */
  transicionar(destino: EstadoSgi, actorId: string, hoy = new Date(), permitirAutoAprobacion = false): void {
    if (!this.puedeTransicionarA(destino)) {
      throw new ErrorDominio(
        'transicion_ilegal',
        `No se puede pasar de ${this.estado} a ${destino}.`,
      );
    }

    if (destino === 'PARA_FIRMA') {
      this.revisadoPorId = actorId;
    }

    // Reabrir un aprobado invalida la aprobación y la fecha de revisión.
    if (destino === 'EN_PROCESO' && this.estado === 'APROBADO') {
      this.aprobadoPorId = null;
      this.fechaAprobacion = null;
      this.fechaRevision = null;
    }

    if (destino === 'APROBADO') {
      // Segregación de funciones: quien elabora no aprueba. El administrador
      // queda exento (`permitirAutoAprobacion`): en una operación chica la
      // misma persona redacta y aprueba, y bloquearlo la deja sin salida.
      if (this.elaboradoPorId && this.elaboradoPorId === actorId && !permitirAutoAprobacion) {
        throw new ErrorDominio(
          'segregacion_funciones',
          'Quien elabora un documento no puede aprobarlo.',
        );
      }
      this.aprobadoPorId = actorId;
      this.fechaAprobacion = hoy;
      // Al aprobar se fija la próxima revisión: fecha de aprobación + ciclo.
      this.fechaRevision = sumarMeses(hoy, this.cicloRevisionMeses);
    }

    this.estado = destino;
  }

  /**
   * Número de versión de una revisión nueva. Cambio mayor (1.0 → 2.0) para una
   * reescritura; menor (1.0 → 1.1) para un ajuste.
   */
  static siguienteVersion(actual: string, tipo: 'mayor' | 'menor'): string {
    const [may, men = 0] = actual.split('.').map((n) => parseInt(n, 10) || 0);
    return tipo === 'mayor' ? `${may + 1}.0` : `${may}.${men + 1}`;
  }
}

/** Suma meses respetando fin de mes (31-ene + 1 mes = 28/29-feb). */
export function sumarMeses(fecha: Date, meses: number): Date {
  const d = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  const diaOriginal = d.getDate();
  d.setMonth(d.getMonth() + meses);
  if (d.getDate() < diaOriginal) d.setDate(0);
  return d;
}

/**
 * Nombre con que se baja un archivo: «CÓDIGO - Título.ext». Se arma con el
 * código asignado y el título de la plataforma, no con el nombre del archivo
 * original (que suele traer el código y el número de capítulo repetidos).
 */
export function nombreDeDescarga(codigo: string, titulo: string, nombreArchivo: string | null): string {
  const ext = nombreArchivo?.match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? '';
  // Si el título ya empieza con el código, queda una sola vez.
  const cod = codigo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const limpio = titulo.replace(new RegExp('^\\s*' + cod + '\\s*[-–—:]*\\s*', 'i'), '').trim();
  const base = limpio ? `${codigo} - ${limpio}` : codigo;
  return base.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120).trim() + ext;
}
