import { EstadoDocumento } from '../../../../packages/domain/documentos.schema';

/**
 * Entidad de dominio. No conoce Prisma, S3 ni HTTP: solo las reglas del
 * negocio documental. Se puede probar sin levantar infraestructura.
 */
export class Documento {
  private constructor(
    readonly id: string,
    readonly trabajadorId: string,
    readonly tipoDocumentoId: string,
    public nombre: string,
    public fechaEmision: Date | null,
    public fechaVencimiento: Date | null,
    public versionActual: number,
    readonly critico: boolean,
  ) {}

  static crear(props: {
    id: string;
    trabajadorId: string;
    tipoDocumentoId: string;
    nombre: string;
    fechaEmision?: Date | null;
    fechaVencimiento?: Date | null;
    requiereVencimiento: boolean;
    critico?: boolean;
  }): Documento {
    if (props.requiereVencimiento && !props.fechaVencimiento) {
      throw new ErrorDominio(
        'vencimiento_requerido',
        'Este tipo de documento caduca: indica la fecha de vencimiento.',
      );
    }
    if (props.fechaEmision && props.fechaVencimiento && props.fechaVencimiento <= props.fechaEmision) {
      throw new ErrorDominio(
        'fechas_invertidas',
        'El vencimiento debe ser posterior a la fecha de emisión.',
      );
    }
    return new Documento(
      props.id,
      props.trabajadorId,
      props.tipoDocumentoId,
      props.nombre,
      props.fechaEmision ?? null,
      props.fechaVencimiento ?? null,
      1,
      props.critico ?? false,
    );
  }

  /**
   * El estado se calcula, nunca se guarda. Esta función replica exactamente
   * la vista v_documento_estado para que dominio y base coincidan siempre.
   */
  estado(hoy = new Date()): EstadoDocumento {
    if (!this.fechaVencimiento) return EstadoDocumento.PERMANENTE;
    const d = diasEntre(hoy, this.fechaVencimiento);
    if (d < 0) return EstadoDocumento.VENCIDO;
    if (d === 0) return EstadoDocumento.VENCE_HOY;
    if (d <= 7) return EstadoDocumento.CRITICO;
    if (d <= 30) return EstadoDocumento.POR_VENCER;
    return EstadoDocumento.VIGENTE;
  }

  /** Renovar es cargar una versión nueva y correr el vencimiento, nunca editar la anterior. */
  renovar(nuevoVencimiento: Date | null, hoy = new Date()): void {
    if (nuevoVencimiento && diasEntre(hoy, nuevoVencimiento) < 0) {
      throw new ErrorDominio('renovacion_vencida', 'La renovación ya estaría vencida al cargarla.');
    }
    this.fechaVencimiento = nuevoVencimiento;
    this.versionActual += 1;
  }

  /** Fechas en las que corresponde avisar, según la regla del tipo de documento. */
  fechasDeAviso(diasAlerta: number[]): Date[] {
    if (!this.fechaVencimiento) return [];
    return diasAlerta.map((d) => {
      const f = new Date(this.fechaVencimiento!);
      f.setDate(f.getDate() - d);
      return f;
    });
  }
}

export class ErrorDominio extends Error {
  constructor(readonly code: string, mensaje: string) {
    super(mensaje);
  }
}

export const diasEntre = (desde: Date, hasta: Date): number =>
  Math.round((truncar(hasta).getTime() - truncar(desde).getTime()) / 86_400_000);

const truncar = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
