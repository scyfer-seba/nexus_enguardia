import { ConflictException, Inject, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PLANTILLA_REPO, ALMACEN_DOCX, type PlantillaRepositorio, type AlmacenDocx } from '../domain/puertos';
import { variablesDeDocx } from '../infrastructure/docx.adapter';
import { construirDocx, VARIABLES_FIRMA } from '../infrastructure/docx-builder';
import { PrismaService } from '../../../common/tenant/prisma.service';
import { contextoActual } from '../../../common/tenant/contexto';
import type { DeclaracionVariable } from '../domain/generacion';
import type { SubirVersionPlantillaDTO, ComponerPlantillaDTO } from '../../../../packages/domain/generador.schema';

@Injectable()
export class PlantillasUseCase {
  constructor(
    @Inject(PLANTILLA_REPO) private readonly repo: PlantillaRepositorio,
    @Inject(ALMACEN_DOCX) private readonly almacen: AlmacenDocx,
    private readonly prisma: PrismaService,
  ) {}

  async listar() {
    return { plantillas: await this.repo.listar() };
  }

  async crear(dto: { codigo: string; nombre: string; tipoDocId: string }) {
    const existe = await this.repo.porCodigo(dto.codigo);
    if (existe) throw new ConflictException({ code: 'plantilla_duplicada', detail: `Ya existe una plantilla con el código ${dto.codigo}.` });
    const id = randomUUID();
    await this.repo.crear({ id, ...dto });
    return { id, codigo: dto.codigo };
  }

  async subirVersion(plantillaId: string, dto: SubirVersionPlantillaDTO) {
    const { tenantId } = contextoActual();

    const buf = Buffer.from(dto.docxBase64, 'base64');
    // Lanza si el .docx no es un ZIP válido o no trae word/document.xml.
    const detectadas = variablesDeDocx(buf);

    // Las variables declaradas mandan; una detectada en el .docx pero no
    // declarada se asume manual y obligatoria, para que nadie emita un
    // documento con un marcador olvidado.
    const declaradasPorClave = new Map(dto.variables.map((v) => [v.clave, v]));
    const variables: DeclaracionVariable[] = [
      ...dto.variables,
      ...detectadas
        .filter((c) => !declaradasPorClave.has(c))
        .map((clave): DeclaracionVariable => ({ clave, origen: 'manual', obligatoria: true })),
    ];

    return this.guardarVersion(plantillaId, tenantId, buf, variables, detectadas);
  }

  /**
   * Compone una versión DENTRO de la plataforma: el servidor arma el .docx
   * (logo institucional + título + cuerpo + firmas estándar). Las variables del
   * usuario son `manual`; las de firma se resuelven solas.
   */
  async componer(plantillaId: string, dto: ComponerPlantillaDTO) {
    const { tenantId } = contextoActual();

    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { config: true } });
    const cfg = (tenant?.config ?? {}) as any;
    if (!cfg.logo?.base64) {
      throw new BadRequestException({
        code: 'sin_logo',
        detail: 'Primero sube el logo institucional en Configuración → Identidad: todo documento generado lo lleva.',
      });
    }
    const ext = cfg.logo.mime === 'image/jpeg' ? 'jpg' : 'png';
    const buf = construirDocx({
      titulo: dto.titulo,
      cuerpo: dto.cuerpo,
      logo: { datos: Buffer.from(cfg.logo.base64, 'base64'), ext: ext as 'png' | 'jpg' },
    });

    // Variables declaradas por el usuario (manuales) + las de firma (sistema).
    const claves = new Set<string>();
    const variables: DeclaracionVariable[] = [];
    for (const v of dto.variables) {
      if (claves.has(v.clave)) continue;
      claves.add(v.clave);
      variables.push({ clave: v.clave, origen: 'manual', obligatoria: v.obligatoria });
    }
    for (const v of VARIABLES_FIRMA) {
      if (claves.has(v.clave)) continue;
      claves.add(v.clave);
      variables.push({ clave: v.clave, origen: v.origen, fuente: v.fuente, obligatoria: v.obligatoria });
    }
    // Marcadores que quedaron en el cuerpo pero nadie declaró → manuales
    // obligatorias, para que ninguno se cuele sin resolver.
    for (const clave of variablesDeDocx(buf)) {
      if (!claves.has(clave)) {
        claves.add(clave);
        variables.push({ clave, origen: 'manual', obligatoria: true });
      }
    }

    return this.guardarVersion(plantillaId, tenantId, buf, variables, []);
  }

  private async guardarVersion(
    plantillaId: string,
    tenantId: string,
    buf: Buffer,
    variables: DeclaracionVariable[],
    detectadas: string[],
  ) {
    const version = await this.repo.siguienteVersion(plantillaId);
    const id = randomUUID();
    const clave = `${tenantId}/plantillas/${plantillaId}/v${version}.docx`;
    await this.almacen.guardar(clave, buf);
    await this.repo.agregarVersion({ id, plantillaId, version, objectKeyDocx: clave, variables });
    return { id, version, variables: variables.map((v) => v.clave), detectadas };
  }

  async detalleVersion(id: string) {
    const v = await this.repo.versionPorId(id);
    if (!v) throw new NotFoundException({ code: 'version_inexistente', detail: 'Esa versión de plantilla no existe.' });
    return v;
  }
}
