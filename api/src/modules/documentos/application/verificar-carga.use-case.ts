import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/tenant/prisma.service';

export interface AvisoCarga { codigo: 'repetido' | 'vencido' | 'fechas' | 'ya_vigente'; mensaje: string }

const fmt = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('-');

/**
 * Controles ANTES de subir un documento. Solo avisan (el usuario decide si sube igual): ninguno es una
 * regla de negocio dura, porque hay casos legítimos (renovar por vencer, guardar un vencido de respaldo).
 *  - repetido:   el mismo archivo (por contenido) ya está cargado en ese trabajador.
 *  - vencido:    la fecha de vencimiento indicada ya pasó.
 *  - fechas:     la emisión es posterior al vencimiento.
 *  - ya_vigente: ese trabajador ya tiene un documento vigente del mismo tipo.
 */
@Injectable()
export class VerificarCargaUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async ejecutar(d: { trabajadorId: string; tipoDocumentoId: string; hashes: string[]; fechaEmision?: string; fechaVencimiento?: string }) {
    const avisos: AvisoCarga[] = [];
    const hoy = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
    const venc = d.fechaVencimiento ? new Date(d.fechaVencimiento + 'T00:00:00Z') : null;
    const emi = d.fechaEmision ? new Date(d.fechaEmision + 'T00:00:00Z') : null;
    if (venc && venc < hoy) avisos.push({ codigo: 'vencido', mensaje: `La fecha de vencimiento (${fmt(venc)}) ya pasó: el documento quedaría vencido desde el primer día.` });
    if (venc && emi && emi > venc) avisos.push({ codigo: 'fechas', mensaje: 'La fecha de emisión es posterior al vencimiento.' });

    await this.prisma.enTenant(async (tx) => {
      if (d.hashes.length) {
        const rep = await tx.documentoVersion.findFirst({
          where: { hashSha256: { in: d.hashes }, documento: { trabajadorId: d.trabajadorId, deletedAt: null } },
          include: { documento: { select: { nombre: true } } }, orderBy: { subidoAt: 'desc' },
        });
        if (rep) avisos.push({ codigo: 'repetido', mensaje: `Este mismo archivo ya está cargado como «${rep.documento.nombre}» (versión ${rep.version}, ${fmt(rep.subidoAt)}).` });
      }
      const previos = await tx.documento.findMany({
        where: { trabajadorId: d.trabajadorId, tipoDocumentoId: d.tipoDocumentoId, deletedAt: null, tipo: { periodico: false } },
        select: { fechaVencimiento: true, tipo: { select: { nombre: true } } },
      });
      const vigente = previos.find((p) => !p.fechaVencimiento || p.fechaVencimiento >= hoy);
      if (vigente) avisos.push({ codigo: 'ya_vigente', mensaje: `Ya tiene «${vigente.tipo.nombre}» vigente${vigente.fechaVencimiento ? ` (vence ${fmt(vigente.fechaVencimiento)})` : ''}. Si es una renovación, mejor ábrelo y carga una versión nueva.` });
    });
    return { avisos };
  }
}
