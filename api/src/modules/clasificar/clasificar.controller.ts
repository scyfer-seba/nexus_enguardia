import { BadRequestException, Body, Controller, Post, UseGuards } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PrismaService } from '../../common/tenant/prisma.service';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { agrupar, claveDeArchivo, fechas, fechasSugeridas, norm, type Pagina } from '../../../packages/domain/clasificar';
import { ZodPipe } from '../documentos/interface/zod.pipe';

const ejecutar = promisify(execFile);
// api/tools/: 4 niveles desde dist/src/modules/clasificar, 3 desde src/ (scripts con tsx).
const OCR = [4, 3].map((n) => path.resolve(__dirname, '../'.repeat(n), 'tools', 'ocr-paginas.py')).find((p) => existsSync(p))!;
const CEDULA = OCR.replace('ocr-paginas.py', 'leer-cedula.py');
const UNIR = OCR.replace('ocr-paginas.py', 'unir-cedula.py');
const MIME: Record<string, string> = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
const lado = z.object({ base64: z.string().min(10).max(14_000_000), nombre: z.string().max(200) });
const unirEsquema = z.object({ frente: lado, reverso: lado });
const esquema = z.object({ base64: z.string().min(10).max(28_000_000), nombre: z.string().max(200) });
const OS10_PRORROGA = '2027-05-28'; // extensión de la ley de seguridad privada: los que vencen antes quedan hasta esta fecha

const mas = (iso: string, meses: number) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + meses);
  return d.toISOString().slice(0, 10);
};

/**
 * «Cargar documentación»: se sube un PDF o una foto, se lee (texto digital u OCR solo en las páginas
 * escaneadas), se separa en documentos y se propone para cada uno: tipo, trabajador, fechas y si ya
 * existe un documento de ese tipo (reemplazar la versión actual o cargar uno nuevo). No guarda nada:
 * la carga la hace la pantalla con el flujo normal de documentos, después de que el usuario confirma.
 */
@Controller('v1/clasificar')
@UseGuards(PermisosGuard)
export class ClasificarController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  @Requiere(PERMISOS.DOC_SUBIR)
  async clasificar(@Body(new ZodPipe(esquema)) dto: z.infer<typeof esquema>) {
    const ext = path.extname(dto.nombre).toLowerCase();
    if (!MIME[ext]) throw new BadRequestException({ code: 'formato_no_admitido', detail: 'Sube un PDF, JPG o PNG.' });
    const buf = Buffer.from(dto.base64, 'base64');

    const dir = await mkdtemp(path.join(tmpdir(), 'eg-clas-'));
    let lectura: { paginas?: Pagina[]; error?: string };
    let cedula: { ok?: boolean; rut?: string; vencimientoCedula?: string } = {};
    try {
      const archivo = path.join(dir, 'doc' + ext);
      await writeFile(archivo, buf);
      lectura = JSON.parse((await ejecutar('python', ['-P', OCR, archivo], { timeout: 230_000, maxBuffer: 50_000_000 })).stdout);
      // Una cédula sola (1-2 páginas o foto): el lector de la zona MRZ da RUT y vencimiento exactos.
      const pags = lectura.paginas ?? [];
      const casiVacio = pags.map((x) => x.texto).join('').replace(/\s/g, '').length < 60; // foto de cédula pegada en una hoja
      if (pags.length <= 2 && (casiVacio || agrupar(pags, () => false)[0]?.clave === 'carnet'))
        cedula = JSON.parse((await ejecutar('python', ['-P', CEDULA, archivo], { timeout: 60_000 }).catch(() => ({ stdout: '{}' }))).stdout || '{}');
    } catch {
      lectura = { error: 'No se pudo leer el archivo (¿está dañado o protegido?).' };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    if (!lectura.paginas) throw new BadRequestException({ code: 'ilegible', detail: lectura.error });

    const [trabajadores, tipos] = await this.prisma.enTenant((tx) => Promise.all([
      tx.trabajador.findMany({ where: { deletedAt: null }, select: { id: true, rut: true, nombres: true, apellidos: true, estado: true, instalacion: { select: { nombre: true } } } }),
      tx.tipoDocumento.findMany({ where: { activo: true } }),
    ]));
    const porRut = new Map(trabajadores.map((t) => [t.rut.toUpperCase(), t]));
    const tipoDe = new Map(tipos.map((t) => [t.clave, t]));
    const grupos = agrupar(lectura.paginas, (r) => porRut.has(r));
    if (grupos.length === 1 && !grupos[0].clave) {
      const c = claveDeArchivo(path.basename(dto.nombre));
      if (c) Object.assign(grupos[0], { clave: c, puntaje: 0.5 }); // confianza baja: solo por el nombre
    }
    if (cedula.ok && grupos.length === 1) {
      Object.assign(grupos[0], { clave: 'carnet', puntaje: Math.max(grupos[0].puntaje, 1.15) });
      if (cedula.rut && porRut.has(cedula.rut.toUpperCase())) grupos[0].ruts = [cedula.rut.toUpperCase()];
    }

    // Sin RUT legible: se busca por nombre (ambos apellidos y el primer nombre presentes en el texto).
    const porNombre = (texto: string, exigeNombre = true) => {
      const t = norm(texto);
      return trabajadores.filter((w) => {
        const ap = norm(w.apellidos).split(/\s+/).filter((x) => x.length >= 3);
        const nom = norm(w.nombres).split(/\s+/)[0];
        return ap.length >= 2 && ap.every((a) => t.includes(a)) && (!exigeNombre || (!!nom && t.includes(nom)));
      });
    };

    const pdfOriginal = ext === '.pdf' && grupos.length > 1 ? await PDFDocument.load(buf, { ignoreEncryption: true }) : null;
    const hoy = new Date().toISOString().slice(0, 10);

    const salida = [];
    for (const g of grupos) {
      let parte = buf;
      if (pdfOriginal) {
        const nuevo = await PDFDocument.create();
        const ps = await nuevo.copyPages(pdfOriginal, Array.from({ length: g.hasta - g.desde + 1 }, (_, i) => g.desde + i));
        ps.forEach((p) => nuevo.addPage(p));
        parte = Buffer.from(await nuevo.save());
      }
      const hash = createHash('sha256').update(parte).digest('hex');
      let personas = g.ruts.length ? g.ruts.map((r) => porRut.get(r)!).filter(Boolean) : porNombre(g.texto);
      // Reverso de cédula sin RUT legible: el nombre viene en la MRZ («GONZALEZ<HIDALGO<<JAVIER»).
      if (!personas.length && g.clave === 'carnet') personas = porNombre(g.texto.replace(/</g, ' '), false).slice(0, 3);
      if (!personas.length && grupos.length === 1) personas = porNombre(path.basename(dto.nombre).replace(/[_\-.]+/g, ' '), false).slice(0, 3);
      const tipo = g.clave ? tipoDe.get(g.clave) ?? null : null;

      let { emision, vencimiento } = fechasSugeridas(g.texto, hoy);
      if (g.clave === 'carnet') {
        // La cédula trae «FECHA DE NACIMIENTO» antes que la emisión: se toma solo la fecha que sigue a «EMISIÓN».
        const i = norm(g.texto).search(/EMISION/);
        emision = i < 0 ? null : fechas(g.texto).find((f) => f.pos > i && f.pos - i < 80)?.iso ?? null;
        if (cedula.ok) vencimiento = cedula.vencimientoCedula ?? vencimiento;
      }
      if (tipo && !vencimiento && emision) {
        if (tipo.clave === 'os10') vencimiento = mas(emision, 36);
        else if (tipo.vigenciaMeses) vencimiento = mas(emision, tipo.vigenciaMeses);
      }
      if (tipo?.clave === 'os10' && vencimiento && vencimiento < OS10_PRORROGA) vencimiento = OS10_PRORROGA;

      const actuales = tipo && personas.length
        ? await this.prisma.enTenant((tx) => tx.documento.findMany({
            where: { tipoDocumentoId: tipo.id, trabajadorId: { in: personas.map((p) => p.id) }, deletedAt: null },
            orderBy: { createdAt: 'desc' },
            select: { id: true, trabajadorId: true, nombre: true, fechaVencimiento: true, versiones: { orderBy: { version: 'desc' }, take: 1, select: { version: true, subidoAt: true } } },
          }))
        : [];
      const repetidos = actuales.length
        ? new Set((await this.prisma.enTenant((tx) => tx.documentoVersion.findMany({ where: { documentoId: { in: actuales.map((a) => a.id) }, hashSha256: hash }, select: { documentoId: true } }))).map((v) => v.documentoId))
        : new Set<string>();

      salida.push({
        paginas: [g.desde + 1, g.hasta + 1],
        tipo: tipo ? { id: tipo.id, clave: tipo.clave, nombre: tipo.nombre, periodico: tipo.periodico, esRevision: tipo.esRevision } : null,
        confianza: g.puntaje >= 1.15 ? 'alta' : g.puntaje >= 1 ? 'media' : 'baja',
        alternativas: g.alternativas.map((c) => tipoDe.get(c)).filter(Boolean).map((t) => ({ id: t!.id, nombre: t!.nombre })),
        personas: personas.map((p) => {
          const a = actuales.find((x) => x.trabajadorId === p.id);
          return {
            id: p.id, rut: p.rut, nombre: `${p.nombres} ${p.apellidos}`, estado: p.estado, instalacion: p.instalacion?.nombre ?? null,
            actual: a ? { id: a.id, nombre: a.nombre, vence: a.fechaVencimiento?.toISOString().slice(0, 10) ?? null, version: a.versiones[0]?.version ?? 0,
              subido: a.versiones[0]?.subidoAt ?? null, mismoArchivo: repetidos.has(a.id) } : null,
          };
        }),
        emision, vencimiento,
        periodo: tipo?.periodico && emision ? emision.slice(0, 7) : null,
        modulo: tipo?.clave === 'licencia' ? 'licencias' : null,
        mrz: /<{4,}/.test(g.texto), // reverso de cédula: al unir frente y reverso, va abajo
        ocr: lectura.paginas.slice(g.desde, g.hasta + 1).some((p) => p.ocr),
        extracto: g.texto.replace(/\s+/g, ' ').trim().slice(0, 240),
        // Archivo de esta parte cuando el escaneo traía varios documentos; si es uno solo, la pantalla usa el original.
        parte: pdfOriginal ? { base64: parte.toString('base64'), mime: 'application/pdf' } : null,
        mime: MIME[ext],
      });
    }
    return { paginas: lectura.paginas.length, conOcr: lectura.paginas.filter((p) => p.ocr).length, documentos: salida };
  }

  /** Frente y reverso de una cédula (dos fotos o PDF) en UNA página PDF, para cargarla como un solo documento. */
  @Post('unir-cedula')
  @Requiere(PERMISOS.DOC_SUBIR)
  async unirCedula(@Body(new ZodPipe(unirEsquema)) dto: z.infer<typeof unirEsquema>) {
    const dir = await mkdtemp(path.join(tmpdir(), 'eg-ced-'));
    try {
      const rutas = [];
      for (const [i, l] of [dto.frente, dto.reverso].entries()) {
        const ext = path.extname(l.nombre).toLowerCase();
        if (!MIME[ext]) throw new BadRequestException({ code: 'formato_no_admitido', detail: 'La cédula debe ser PDF, JPG o PNG.' });
        const r = path.join(dir, `lado${i}${ext}`);
        await writeFile(r, Buffer.from(l.base64, 'base64'));
        rutas.push(r);
      }
      const salida = path.join(dir, 'cedula.pdf');
      await ejecutar('python', ['-P', UNIR, rutas[0], rutas[1], salida], { timeout: 60_000 });
      return { base64: (await readFile(salida)).toString('base64') };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
