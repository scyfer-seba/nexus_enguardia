/**
 * Pruebas del dominio del SGI: la máquina de estados y sus precondiciones.
 * Sin Prisma: la entidad no toca la base, y esa es la razón de separarla.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { DocumentoSgi, TRANSICIONES, nombreDeDescarga } from '../src/modules/sistema-gestion/domain/documento-sgi';

const ELABORADOR = '00000000-0000-4000-8000-00000000000e';
const APROBADOR = '00000000-0000-4000-8000-00000000000a';

const nuevo = (over: Partial<Parameters<typeof DocumentoSgi.crear>[0]> = {}) =>
  DocumentoSgi.crear({
    id: '00000000-0000-4000-8000-000000000001',
    procesoId: '00000000-0000-4000-8000-000000000002',
    procesoCodigo: 'SEG',
    tipo: 'procedimiento',
    correlativo: 1,
    titulo: 'Uso de la fuerza',
    elaboradoPorId: ELABORADOR,
    cicloRevisionMeses: 12,
    ...over,
  });

/** Lleva un documento nuevo hasta APROBADO con un aprobador distinto. */
const hastaAprobado = () => {
  const d = nuevo();
  d.transicionar('PARA_FIRMA', ELABORADOR);
  d.transicionar('APROBADO', APROBADOR);
  return d;
};

describe('Código del documento', () => {
  it('usa prefijo por tipo + proceso + correlativo de 3 dígitos', () => {
    expect(nuevo({ tipo: 'procedimiento', correlativo: 1 }).codigo).toBe('PR-SEG-001');
    expect(nuevo({ tipo: 'registro', correlativo: 42 }).codigo).toBe('RG-SEG-042');
    expect(nuevo({ tipo: 'mapa', correlativo: 7 }).codigo).toBe('FL-SEG-007');
  });

  it('rechaza un tipo desconocido y un correlativo fuera de rango', () => {
    expect(() => nuevo({ tipo: 'inventado' as any })).toThrow();
    expect(() => DocumentoSgi.generarCodigo('procedimiento', 'SEG', 0)).toThrow();
    expect(() => DocumentoSgi.generarCodigo('procedimiento', 'SEG', 1000)).toThrow();
  });
});

describe('Segregación de funciones', () => {
  it('quien elabora no puede aprobar', () => {
    const d = nuevo();
    d.transicionar('PARA_FIRMA', ELABORADOR);
    expect(() => d.transicionar('APROBADO', ELABORADOR)).toThrow(/no puede aprobarlo/i);
  });

  it('otro usuario sí puede aprobar', () => {
    const d = hastaAprobado();
    expect(d.estado).toBe('APROBADO');
    expect(d.aprobadoPorId).toBe(APROBADOR);
    expect(d.fechaAprobacion).toBeInstanceOf(Date);
  });
});

describe('Aprobación', () => {
  it('al aprobar calcula fechaRevision = aprobación + ciclo', () => {
    const d = nuevo();
    d.transicionar('PARA_FIRMA', ELABORADOR);
    d.transicionar('APROBADO', APROBADOR, new Date(2025, 0, 15));
    expect(d.fechaRevision).toEqual(new Date(2026, 0, 15));
  });

  it('respeta el ciclo configurado (6 meses)', () => {
    const d = nuevo({ cicloRevisionMeses: 6 });
    d.transicionar('PARA_FIRMA', ELABORADOR);
    d.transicionar('APROBADO', APROBADOR, new Date(2025, 0, 31));
    // 31-ene + 6 meses = 31-jul (mismo día existe).
    expect(d.fechaRevision).toEqual(new Date(2025, 6, 31));
  });
});

describe('Transiciones', () => {
  it('no se puede saltar de EN_PROCESO a APROBADO', () => {
    expect(() => nuevo().transicionar('APROBADO', APROBADOR)).toThrow(/No se puede pasar/i);
  });

  it('PARA_FIRMA puede devolverse a EN_PROCESO', () => {
    const d = nuevo();
    d.transicionar('PARA_FIRMA', ELABORADOR);
    d.transicionar('EN_PROCESO', ELABORADOR);
    expect(d.estado).toBe('EN_PROCESO');
  });

  it('reabrir un APROBADO borra la aprobación y la fecha de revisión', () => {
    const d = hastaAprobado();
    d.transicionar('EN_PROCESO', APROBADOR);
    expect(d.estado).toBe('EN_PROCESO');
    expect(d.aprobadoPorId).toBeNull();
    expect(d.fechaAprobacion).toBeNull();
    expect(d.fechaRevision).toBeNull();
    expect(TRANSICIONES.APROBADO).toEqual(['EN_PROCESO']);
  });
});

describe('Versionado', () => {
  it('reactivar es una versión nueva, no revertir el estado', () => {
    expect(DocumentoSgi.siguienteVersion('1.0', 'menor')).toBe('1.1');
    expect(DocumentoSgi.siguienteVersion('1.3', 'mayor')).toBe('2.0');
  });
});

describe('Nombre de descarga', () => {
  it('usa el código y el título de la plataforma, sin repetir el nombre original del archivo', () => {
    expect(nombreDeDescarga('PR-GOS-001', 'PROCEDIMIENTO CONTROL DE INFORMACION DOCUMENTADA', '1- PR-GOS-001-PROCEDIMIENTO CONTROL DOCUMENTAL.docx'))
      .toBe('PR-GOS-001 - PROCEDIMIENTO CONTROL DE INFORMACION DOCUMENTADA.docx');
  });
  it('si el título ya empieza con el código, queda una sola vez; sin título, solo el código', () => {
    expect(nombreDeDescarga('MT-GOS-010', 'MT-GOS-010 - Descriptor de cargo', 'x.xlsx')).toBe('MT-GOS-010 - Descriptor de cargo.xlsx');
    expect(nombreDeDescarga('MT-GOS-010', '', 'x.xlsx')).toBe('MT-GOS-010.xlsx');
  });
  it('quita caracteres que Windows no admite y acota el largo', () => {
    const n = nombreDeDescarga('PR-GOS-001', 'A/B: "C" ' + 'x'.repeat(300), 'a.pdf');
    expect(n).not.toMatch(/[\/:*?"<>|]/);
    expect(n.length).toBeLessThanOrEqual(124);
    expect(n.endsWith('.pdf')).toBe(true);
  });
});
