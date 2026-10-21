/**
 * Pruebas del dominio del SGI: la máquina de estados y sus precondiciones.
 * Sin Prisma: la entidad no toca la base, y esa es la razón de separarla.
 *
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { DocumentoSgi, TRANSICIONES } from '../src/modules/sistema-gestion/domain/documento-sgi';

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
  d.transicionar('EN_REVISION', ELABORADOR);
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
    d.transicionar('EN_REVISION', ELABORADOR);
    expect(() => d.transicionar('APROBADO', ELABORADOR)).toThrow(/no puede aprobarlo/i);
  });

  it('otro usuario sí puede aprobar', () => {
    const d = hastaAprobado();
    expect(d.estado).toBe('APROBADO');
    expect(d.aprobadoPorId).toBe(APROBADOR);
    expect(d.fechaAprobacion).toBeInstanceOf(Date);
  });
});

describe('Publicación', () => {
  it('no se puede poner VIGENTE sin aprobación registrada', () => {
    // Un documento en APROBADO al que se le borra el aprobador (caso defensivo).
    const d = hastaAprobado();
    (d as any).aprobadoPorId = null;
    expect(() => d.transicionar('VIGENTE', APROBADOR)).toThrow(/sin aprobación/i);
  });

  it('al publicar calcula fechaRevision = publicación + ciclo', () => {
    const d = hastaAprobado();
    const hoy = new Date(2025, 0, 15);
    d.transicionar('VIGENTE', APROBADOR, hoy);
    expect(d.estado).toBe('VIGENTE');
    expect(d.fechaRevision).toEqual(new Date(2026, 0, 15));
  });

  it('respeta el ciclo configurado (6 meses)', () => {
    const d = nuevo({ cicloRevisionMeses: 6 });
    d.transicionar('EN_REVISION', ELABORADOR);
    d.transicionar('APROBADO', APROBADOR);
    d.transicionar('VIGENTE', APROBADOR, new Date(2025, 0, 31));
    // 31-ene + 6 meses = 31-jul (mismo día existe).
    expect(d.fechaRevision).toEqual(new Date(2025, 6, 31));
  });
});

describe('Transiciones ilegales y terminalidad', () => {
  it('no se puede saltar de BORRADOR a VIGENTE', () => {
    expect(() => nuevo().transicionar('VIGENTE', APROBADOR)).toThrow(/No se puede pasar/i);
  });

  it('OBSOLETO es terminal: ninguna transición sale de ahí', () => {
    const d = hastaAprobado();
    d.transicionar('VIGENTE', APROBADOR);
    d.transicionar('OBSOLETO', APROBADOR);
    expect(TRANSICIONES.OBSOLETO).toEqual([]);
    for (const destino of ['EN_REVISION', 'VIGENTE', 'BORRADOR', 'APROBADO'] as const) {
      expect(() => d.transicionar(destino, APROBADOR)).toThrow(/terminal/i);
    }
  });

  it('un documento vencido de revisión se degrada a NO_CONFORME', () => {
    const d = hastaAprobado();
    d.transicionar('VIGENTE', APROBADOR, new Date(2024, 0, 1));
    // fechaRevision quedó en 2025-01-01; hoy es posterior.
    expect(d.marcarNoConformePorVencimiento(new Date(2025, 5, 1))).toBe(true);
    expect(d.estado).toBe('NO_CONFORME');
  });
});

describe('Versionado', () => {
  it('reactivar es una versión nueva, no revertir el estado', () => {
    expect(DocumentoSgi.siguienteVersion('1.0', 'menor')).toBe('1.1');
    expect(DocumentoSgi.siguienteVersion('1.3', 'mayor')).toBe('2.0');
  });
});
