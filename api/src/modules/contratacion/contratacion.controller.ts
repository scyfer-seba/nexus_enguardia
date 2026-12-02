import { BadRequestException, Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { PermisosGuard, Requiere } from '../../common/rbac/permisos.guard';
import { PERMISOS } from '../../../packages/domain/documentos.schema';
import { rutValido } from '../../../packages/domain/rut';
import { ZodPipe } from '../documentos/interface/zod.pipe';
import { rellenarDocx } from './docx.adapter';
import { valoresAnexo, valoresContrato } from './formato';

const ejecutar = promisify(execFile);
const RAIZ = path.resolve(__dirname, '../../../..'); // dist/src/modules/contratacion → api/
const PLANTILLAS = path.join(RAIZ, 'plantillas');
const TOOLS = path.join(RAIZ, 'tools');
// Las plantillas reales (con los representantes legales) no van al repositorio: si faltan, se usan las de ejemplo.
const leerPlantilla = (nombre: string) =>
  readFile(path.join(PLANTILLAS, nombre)).catch(() => readFile(path.join(PLANTILLAS, 'ejemplo', nombre)));
const SOFFICE = process.env.SOFFICE ?? (process.platform === 'win32' ? 'C:/Program Files/LibreOffice/program/soffice.exe' : 'soffice');

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD');
const txt = (max = 200) => z.string().trim().min(1, 'Obligatorio').max(max);
const monto = z.coerce.number().int().min(0).max(99_999_999);
const persona = {
  rut: z.string().refine(rutValido, 'RUT inválido'), nombres: txt(80), apellidos: txt(80), sexo: z.enum(['M', 'F']),
  mandante: txt(), proyecto: txt(), direccionServicio: txt(),
};
const contratoSchema = z.object({
  ...persona, nacionalidad: txt(40), estadoCivil: txt(40), fechaNacimiento: fecha, domicilio: txt(), email: txt(120), celular: txt(30),
  banco: txt(60), tipoCuenta: txt(40), numeroCuenta: txt(40), afp: txt(40), salud: txt(40),
  sueldoBase: monto, locomocion: monto, colacion: monto, horario: txt(60),
  fechaContrato: fecha, fechaIngreso: fecha, fechaTermino: fecha,
});
const anexoSchema = z.object({ ...persona, fechaAnexo: fecha, fechaDesde: fecha });
const cedulaSchema = z.object({ base64: z.string().min(10).max(14_000_000), nombre: z.string().max(200) });

/** Carpeta temporal que se borra pase lo que pase. */
async function enTemporal<T>(fn: (dir: string) => Promise<T>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'eg-'));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

/**
 * Contratación: lee la cédula (zona MRZ, validada con sus dígitos de control) y arma el contrato
 * de guardia + inducción o el anexo de vinculación desde las plantillas Word, entregando un PDF
 * con texto seleccionable. No guarda nada: el contrato que vale es el firmado, que se sube después.
 * ponytail: un LibreOffice por documento (~5-15 s); si hay muchos usuarios simultáneos, una cola.
 */
@Controller('v1/contratacion')
@UseGuards(PermisosGuard)
export class ContratacionController {
  @Post('cedula')
  @Requiere(PERMISOS.PERSONAL_CREAR)
  async cedula(@Body(new ZodPipe(cedulaSchema)) dto: z.infer<typeof cedulaSchema>) {
    const ext = path.extname(dto.nombre).toLowerCase();
    if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) throw new BadRequestException({ code: 'formato_no_admitido', detail: 'Sube la cédula en PDF, JPG o PNG.' });
    return enTemporal(async (dir) => {
      const archivo = path.join(dir, 'cedula' + ext);
      await writeFile(archivo, Buffer.from(dto.base64, 'base64'));
      const { stdout } = await ejecutar('python', ['-P', path.join(TOOLS, 'leer-cedula.py'), archivo], { timeout: 180_000 });
      return JSON.parse(stdout);
    });
  }

  @Post('contrato')
  @Requiere(PERMISOS.PERSONAL_CREAR)
  async contrato(@Body(new ZodPipe(contratoSchema)) dto: any, @Res() res: Response) {
    await this.pdf(res, 'contrato-guardia.docx', valoresContrato(dto), `Contrato ${dto.nombres} ${dto.apellidos}.pdf`);
  }

  @Post('anexo')
  @Requiere(PERMISOS.PERSONAL_CREAR)
  async anexo(@Body(new ZodPipe(anexoSchema)) dto: any, @Res() res: Response) {
    await this.pdf(res, 'anexo-vinculacion.docx', valoresAnexo(dto), `Anexo ${dto.nombres} ${dto.apellidos}.pdf`);
  }

  private async pdf(res: Response, plantilla: string, valores: Record<string, string>, nombre: string) {
    const pdf = await enTemporal(async (dir) => {
      const docx = path.join(dir, 'doc.docx'), salida = path.join(dir, 'doc.pdf');
      await writeFile(docx, rellenarDocx(await leerPlantilla(plantilla), valores));
      // LibreOffice sin pantalla. Perfil propio en la carpeta temporal: dos conversiones a la vez no chocan.
      await ejecutar(SOFFICE, ['--headless', '--norestore', `-env:UserInstallation=${pathToFileURL(path.join(dir, 'perfil')).href}`,
        '--convert-to', 'pdf', '--outdir', dir, docx], { timeout: 120_000 });
      return readFile(salida);
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre.normalize('NFD').replace(/[^\w.\- ]/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  }
}
