import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { PassThrough, Readable } from 'node:stream';
import archiver from 'archiver';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { STORAGE, type AlmacenArchivos } from '../domain/puertos';
import { esDeSemilla } from './obtener-descarga.use-case';
import { contextoActual } from '../../../common/tenant/contexto';
import { PERMISOS, TIPOS_SENSIBLES } from '../../../../packages/domain/documentos.schema';
import { construirFichaPdf, datosFicha } from '../../personal/ficha-pdf';

/** Tope de seguridad: por encima, el ZIP tarda demasiado y satura memoria. */
const MAXIMO_ARCHIVOS = 2_000;

/**
 * Expediente en ZIP, con la estructura de carpetas que usaría una carpeta
 * física de RR.HH.:
 *
 *   MUÑOZ MATIAS - 12.345.678-9/
 *     LIQUIDACIONES/
 *       2026-07 Liquidacion de sueldo v2.pdf
 *       2026-06 Liquidacion de sueldo v1.pdf
 *     ACREDITACION/
 *       2027-03-15 Credencial OS-10 v3.pdf
 *     _INVENTARIO.csv
 *     _FICHA DEL TRABAJADOR.pdf
 *
 * Decisiones que importan:
 *
 *   · Se transmite en streaming. Un expediente de 200 trabajadores pesa
 *     gigabytes; juntarlo en memoria antes de responder tumbaría el proceso.
 *     Con `archiver` sobre un PassThrough, los bytes salen mientras se leen.
 *   · Solo se incluye la versión VIGENTE de cada documento. Las anteriores
 *     están en el versionado y meterlas multiplicaría el peso sin que nadie
 *     las pida en una fiscalización.
 *   · Los nombres llevan la fecha delante para que el orden alfabético del
 *     explorador de archivos sea también el cronológico.
 *   · Cada carpeta de trabajador lleva un `_INVENTARIO.csv` con lo que hay y
 *     lo que falta. Es lo que convierte un ZIP en un expediente auditable:
 *     sin él, nadie sabe si faltan documentos o simplemente no se exportaron.
 */
@Injectable()
export class ExportarZipUseCase {
  private readonly log = new Logger('ExportarZip');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: AlmacenArchivos,
  ) {}

  /**
   * @param trabajadorId  si se indica, expediente de una sola persona
   * @param filtros       instalación y estado, para exportar por lotes
   */
  async ejecutar(opciones: {
    trabajadorId?: string;
    instalacionId?: string;
    soloVencidos?: boolean;
  }): Promise<{ stream: Readable; nombre: string }> {
    const { tenantId, usuarioId, permisos } = contextoActual(); // se lee aquí: el ZIP se arma en segundo plano
    const veSalud = permisos.has(PERMISOS.DOC_SENSIBLE);
    const datos = await this.prisma.enTenant(async (tx) => {
      const trabajadores = await tx.trabajador.findMany({
        where: {
          deletedAt: null,
          ...(opciones.trabajadorId ? { id: opciones.trabajadorId } : {}),
          ...(opciones.instalacionId ? { instalacionId: opciones.instalacionId } : {}),
        },
        include: {
          cargo: true,
          instalacion: true,
          supervisor: { select: { nombres: true, apellidos: true } },
          documentos: {
            where: { deletedAt: null },
            include: {
              tipo: true,
              versiones: { orderBy: { version: 'desc' }, take: 1 },
            },
          },
        },
        orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
        take: 500,
      });

      if (trabajadores.length === 0) {
        throw new NotFoundException({
          code: 'sin_trabajadores',
          detail: 'No hay trabajadores que coincidan con esos filtros.',
        });
      }

      // Tipos que alguna instalación exige a su dotación: se anexan a cada
      // trabajador para que el inventario de faltantes del expediente incluya
      // lo que pide la instalación, no solo lo que pide el cargo.
      const tiposInst = await tx.tipoDocumento.findMany({
        where: { activo: true },
        select: { clave: true, instalacionesSolicitan: true },
      });
      for (const t of trabajadores) {
        (t as any).__reqInstalacion = t.instalacionId
          ? tiposInst
              .filter((td) => td.instalacionesSolicitan.includes(t.instalacionId as string))
              .map((td) => td.clave)
          : [];
      }

      const total = trabajadores.reduce((n, t) => n + t.documentos.length, 0);
      if (total > MAXIMO_ARCHIVOS) {
        throw new ForbiddenException({
          code: 'exportacion_demasiado_grande',
          detail: `La selección tiene ${total} documentos y el máximo por ZIP es ${MAXIMO_ARCHIVOS}. Filtra por instalación o exporta por partes.`,
        });
      }

      // Datos de la ficha (la misma que se descarga suelta): se leen aquí, dentro de la transacción;
      // el PDF se arma después, al poblar el ZIP, sin volver a la base.
      const [empresa, usuario] = await Promise.all([
        tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
        tx.usuario.findUnique({ where: { id: usuarioId }, select: { nombre: true } }),
      ]);
      for (const t of trabajadores) (t as any).__ficha = datosFicha(t, empresa, usuario?.nombre ?? 'Usuario', t.documentos);

      return trabajadores;
    });

    const zip = archiver('zip', {
      // Nivel 1, no 9: los PDF y JPG ya vienen comprimidos, así que subir el
      // nivel gasta CPU para ganar un 1 % de tamaño.
      zlib: { level: 1 },
    });
    const salida = new PassThrough();
    zip.pipe(salida);

    // Se puebla en segundo plano: `archiver` va empujando al PassThrough
    // mientras el cliente ya está recibiendo. No se hace `await` aquí, o el
    // navegador esperaría a que terminara todo antes del primer byte.
    void this.poblar(zip, datos, veSalud).catch((e) => {
      this.log.error(`Fallo armando el ZIP: ${e?.message ?? e}`);
      zip.abort();
      salida.destroy(e);
    });

    const nombre =
      datos.length === 1
        ? `expediente-${carpetaDe(datos[0]).replace(/[^\w-]/g, '_')}.zip`
        : `expedientes-${new Date().toISOString().slice(0, 10)}.zip`;

    return { stream: salida, nombre };
  }

  /**
   * Cuánto pesaría el ZIP, sin armarlo: la interfaz lo usa para pedir
   * confirmación antes de una descarga masiva (p.ej. la dotación completa).
   */
  async resumen(opciones: { trabajadorId?: string; instalacionId?: string }) {
    return this.prisma.enTenant(async (tx) => {
      const deQuien = {
        deletedAt: null,
        ...(opciones.trabajadorId ? { id: opciones.trabajadorId } : {}),
        ...(opciones.instalacionId ? { instalacionId: opciones.instalacionId } : {}),
      };
      const [trabajadores, docs] = await Promise.all([
        tx.trabajador.count({ where: deQuien }),
        tx.documento.findMany({
          where: { deletedAt: null, trabajador: deQuien },
          select: { versiones: { orderBy: { version: 'desc' }, take: 1, select: { tamanoBytes: true } } },
        }),
      ]);
      const vigentes = docs.map((d) => d.versiones[0]).filter(Boolean);
      return {
        trabajadores,
        archivos: vigentes.length,
        bytes: vigentes.reduce((s, v) => s + v.tamanoBytes, 0),
        maximo: MAXIMO_ARCHIVOS,
      };
    });
  }

  private async poblar(zip: archiver.Archiver, trabajadores: any[], veSalud: boolean) {
    for (const t of trabajadores) {
      const carpeta = carpetaDe(t);
      const inventario: string[][] = [];

      for (const doc of t.documentos) {
        const v = doc.versiones[0];
        const categoria = sanear(doc.tipo.categoria || 'SIN CATEGORIA').toUpperCase();

        if (!v) {
          inventario.push([doc.tipo.nombre, categoria, '—', 'SIN ARCHIVO', fecha(doc.fechaVencimiento)]);
          continue;
        }
        // Salud sin permiso: figura en el inventario, pero el archivo no sale del sistema.
        if (TIPOS_SENSIBLES.includes(doc.tipo.clave) && !veSalud) {
          inventario.push([doc.tipo.nombre, categoria, `v${v.version}`, 'OMITIDO (dato de salud)', fecha(doc.fechaVencimiento)]);
          continue;
        }

        // La fecha delante del nombre hace que el orden alfabético del
        // explorador coincida con el cronológico. Se usa el vencimiento si
        // lo hay, y si no la emisión.
        const marca = (doc.fechaVencimiento ?? doc.fechaEmision)?.toISOString().slice(0, 10) ?? 's-f';
        const ext = v.mime === 'application/pdf' ? 'pdf' : v.mime === 'image/png' ? 'png' : 'jpg';
        const archivo = `${carpeta}/${categoria}/${marca} ${sanear(doc.tipo.nombre)} v${v.version}.${ext}`;

        try {
          const contenido = await this.storage.leer(v.storageKey);
          zip.append(contenido, { name: archivo });
          inventario.push([
            doc.tipo.nombre, categoria, `v${v.version}`, 'INCLUIDO', fecha(doc.fechaVencimiento),
          ]);
        } catch {
          // Un archivo ausente no puede tumbar el expediente entero: se anota
          // en el inventario y se sigue. Es justo el caso de los datos de
          // ejemplo, cuyas claves apuntan a objetos que nunca se subieron.
          inventario.push([
            doc.tipo.nombre, categoria, `v${v.version}`,
            esDeSemilla(v.hashSha256) ? 'DATO DE EJEMPLO, SIN ARCHIVO' : 'ARCHIVO NO ENCONTRADO',
            fecha(doc.fechaVencimiento),
          ]);
        }
      }

      // Documentación exigida (por el cargo o por la instalación) que no está
      // en el archivo. Es la información más valiosa del expediente y no la
      // tiene ninguna carpeta.
      const claves = new Set(t.documentos.map((d: any) => d.tipo.clave));
      const porCargo: string[] = t.cargo?.tiposObligatorios ?? [];
      const porInstalacion: string[] = (t as any).__reqInstalacion ?? [];
      const exigidos = new Set<string>([...porCargo, ...porInstalacion]);
      [...exigidos]
        .filter((c) => !claves.has(c))
        .forEach((c) => {
          const motivo = porCargo.includes(c)
            ? 'FALTA: EXIGIDO POR EL CARGO'
            : 'FALTA: EXIGIDO POR LA INSTALACIÓN';
          inventario.push([c, '—', '—', motivo, '—']);
        });

      zip.append(inventarioCsv(t, inventario), { name: `${carpeta}/_INVENTARIO.csv` });
      try {
        zip.append(Buffer.from(await construirFichaPdf(t.__ficha)), { name: `${carpeta}/_FICHA DEL TRABAJADOR.pdf` });
      } catch (e: any) {
        // Sin ficha el expediente sigue sirviendo: se registra y se continúa.
        this.log.warn(`No se pudo generar la ficha de ${t.rut}: ${e?.message ?? e}`);
      }
    }

    await zip.finalize();
  }
}

/** APELLIDOS NOMBRES - RUT: ordena por apellido en el explorador de archivos. */
const carpetaDe = (t: any) =>
  sanear(`${t.apellidos} ${t.nombres} - ${t.rut}`.toUpperCase());

/**
 * Saneado de nombres para el sistema de archivos.
 *
 * Se conservan las tildes y la eñe —"MUÑOZ" debe verse "MUÑOZ"—, pero se
 * eliminan barras, dos puntos y todo lo que Windows rechaza en un nombre. Sin
 * esto, un tipo de documento llamado "Licencia 1/2 jornada" crearía una
 * subcarpeta fantasma al descomprimir.
 */
const sanear = (s: string) =>
  String(s ?? '')
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || 'SIN NOMBRE';

const fecha = (d: Date | null) => (d ? new Date(d).toLocaleDateString('es-CL') : 'Sin vencimiento');

const inventarioCsv = (t: any, filas: string[][]) => {
  const cab = [
    `Expediente;${t.nombres} ${t.apellidos}`,
    `RUT;${t.rut}`,
    `Cargo;${t.cargo?.nombre ?? 'Sin cargo'}`,
    `Instalacion;${t.instalacion?.nombre ?? 'Sin instalacion'}`,
    `Estado;${t.estado}`,
    `Generado;${new Date().toLocaleString('es-CL')}`,
    '',
    'Documento;Categoria;Version;Situacion;Vence',
  ];
  const cuerpo = filas.map((f) => f.map(csv).join(';'));
  return '\uFEFF' + [...cab, ...cuerpo].join('\r\n');
};

const csv = (v: unknown) => {
  const s = String(v ?? '');
  const limpio = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";\r\n]/.test(limpio) ? `"${limpio.replace(/"/g, '""')}"` : limpio;
};
