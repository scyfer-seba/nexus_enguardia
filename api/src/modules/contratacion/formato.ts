import { formatearRut } from '../../../packages/domain/rut';

/**
 * Convierte los datos del formulario en los textos exactos que llevan las plantillas
 * (`plantillas/contrato-guardia.docx`, `plantillas/anexo-vinculacion.docx`). Funciones puras.
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const partes = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split('-').map(Number); return { a, m, d }; };

/** '2026-11-16' → '16 de noviembre de 2026' (o 'del año 2026' / 'del 2026' según la frase de la plantilla). */
export function fechaLarga(iso: string, union: 'de' | 'del' | 'del año' = 'de') {
  const { a, m, d } = partes(iso);
  return `${d} de ${MESES[m - 1]} ${union} ${a}`;
}
/** '2026-11-16' → '16-NOVIEMBRE-2026' (encabezado de la inducción). */
export const fechaInduccion = (iso: string) => { const { a, m, d } = partes(iso); return `${d}-${MESES[m - 1].toUpperCase()}-${a}`; };

export const miles = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const UNI = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco',
  'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function hasta999(n: number): string {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100), r = n % 100;
  const resto = r < 30 ? UNI[r] : DEC[Math.floor(r / 10)] + (r % 10 ? ' y ' + UNI[r % 10] : '');
  return [CEN[c], resto].filter(Boolean).join(' ');
}

/** 553553 → 'quinientos cincuenta y tres mil quinientos cincuenta y tres' (hasta 999.999.999). */
export function enLetras(n: number): string {
  n = Math.round(n);
  if (n === 0) return 'cero';
  const mill = Math.floor(n / 1e6), mil = Math.floor((n % 1e6) / 1000), uni = n % 1000;
  const out: string[] = [];
  if (mill) out.push(mill === 1 ? 'un millón' : hasta999(mill).replace(/uno$/, 'un') + ' millones');
  if (mil) out.push(mil === 1 ? 'mil' : hasta999(mil).replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un') + ' mil');
  if (uni) out.push(hasta999(uni));
  return out.join(' ');
}

const generoFem = (palabra: string) => palabra.replace(/o$/, 'a'); // soltero→soltera, casado→casada; «conviviente civil» no cambia

export interface DatosContrato {
  rut: string; nombres: string; apellidos: string; sexo: 'M' | 'F'; nacionalidad: string; estadoCivil: string;
  fechaNacimiento: string; domicilio: string; email: string; celular: string;
  banco: string; tipoCuenta: string; numeroCuenta: string; afp: string; salud: string;
  mandante: string; proyecto: string; direccionServicio: string;
  sueldoBase: number; locomocion: number; colacion: number; horario: string;
  fechaContrato: string; fechaIngreso: string; fechaTermino: string;
}

export interface DatosAnexo {
  rut: string; nombres: string; apellidos: string; sexo: 'M' | 'F';
  mandante: string; proyecto: string; direccionServicio: string; fechaAnexo: string; fechaDesde: string;
}

const nombreCompleto = (d: { nombres: string; apellidos: string }) => `${d.nombres.trim()} ${d.apellidos.trim()}`;

export function valoresContrato(d: DatosContrato): Record<string, string> {
  const f = d.sexo === 'F';
  return {
    NOMBRE: nombreCompleto(d),
    NOMBRE_MAYUS: nombreCompleto(d).toUpperCase(),
    RUT: formatearRut(d.rut),
    DON: f ? 'doña' : 'don',
    NACIDO: f ? 'nacida' : 'nacido',
    DOMICILIADO: f ? 'domiciliada' : 'domiciliado',
    NACIONALIDAD: d.nacionalidad.toLowerCase(),
    ESTADO_CIVIL: f ? generoFem(d.estadoCivil) : d.estadoCivil,
    FECHA_NACIMIENTO: fechaLarga(d.fechaNacimiento),
    DOMICILIO: d.domicilio, EMAIL: d.email, CELULAR: d.celular,
    BANCO: d.banco, TIPO_CUENTA: d.tipoCuenta, NUMERO_CUENTA: d.numeroCuenta,
    AFP: d.afp.toUpperCase(), SALUD: d.salud.toUpperCase(),
    MANDANTE: d.mandante, PROYECTO: d.proyecto, DIRECCION_SERVICIO: d.direccionServicio,
    SUELDO_BASE: miles(d.sueldoBase), SUELDO_BASE_LETRAS: enLetras(d.sueldoBase),
    LOCOMOCION: miles(d.locomocion), LOCOMOCION_LETRAS: enLetras(d.locomocion),
    COLACION: miles(d.colacion), COLACION_LETRAS: enLetras(d.colacion),
    HORARIO: d.horario,
    FECHA_CONTRATO: fechaLarga(d.fechaContrato, 'del año'),
    FECHA_INDUCCION: fechaInduccion(d.fechaIngreso),
    FECHA_INGRESO: fechaLarga(d.fechaIngreso, 'del'),
    FECHA_TERMINO: fechaLarga(d.fechaTermino),
  };
}

export function valoresAnexo(d: DatosAnexo): Record<string, string> {
  return {
    DON: d.sexo === 'F' ? 'doña' : 'don',
    NOMBRE_MAYUS: nombreCompleto(d).toUpperCase(),
    // Bajo la firma: primer nombre + apellidos («JESUS ARAYA ARAYA»).
    NOMBRE_FIRMA: `${d.nombres.trim().split(/\s+/)[0]} ${d.apellidos.trim()}`.toUpperCase(),
    RUT: formatearRut(d.rut),
    MANDANTE: d.mandante, PROYECTO: d.proyecto, DIRECCION_SERVICIO: d.direccionServicio,
    FECHA_ANEXO: fechaLarga(d.fechaAnexo, 'del año'),
    FECHA_DESDE: fechaLarga(d.fechaDesde, 'del'),
  };
}
