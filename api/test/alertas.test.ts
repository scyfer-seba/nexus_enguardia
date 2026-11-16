/**
 * Alerta preventiva por correo: un aviso por documento, solo de lo que aún no
 * venció, y sin marcar nada cuando el envío falla o está apagado.
 * Correr con: npm test
 */
import { describe, expect, it } from 'vitest';
import { EvaluarVencimientosUseCase, type AvisoDocumento } from '../src/modules/alertas/application/evaluar-vencimientos.use-case';

const HOY = new Date('2026-11-10T15:00:00Z'); // 12:00 en Chile
const dia = (n: number) => new Date(Date.UTC(2026, 10, 10 + n));

const doc = (id: string, venceEn: number | null, over: any = {}) => ({
  id, trabajadorId: 'w1', deletedAt: null, fechaVencimiento: venceEn === null ? null : dia(venceEn),
  tipo: { nombre: 'Examen preocupacional', critico: true },
  responsable: null,
  trabajador: { nombres: 'María', apellidos: 'Araya', cargo: { nombre: 'Guardia' }, instalacion: null },
  ...over,
});
const alerta = (id: string, d: any, diasAntes: number) => ({ id, documentoId: d.id, diasAntes, estado: 'PENDIENTE', documento: d });

function montar(config: any, filas: any[], fallaPara?: string, noVigentes: string[] = []) {
  const enviados: AvisoDocumento[] = [];
  const cambios: { ids?: string[]; documentoId?: string; estado: string }[] = [];
  const prisma: any = {
    tenant: { findUnique: async () => ({ config }) },
    enTenant: async (fn: any) =>
      fn({
        // Trabajadores sin vínculo vigente (desvinculados, término pasado, contrato vencido).
        $queryRaw: async () => noVigentes.map((id) => ({ id })),
        alerta: {
          findMany: async () => filas,
          updateMany: async ({ where, data }: any) => { cambios.push({ ids: where.id?.in, documentoId: where.documentoId, estado: data.estado }); },
        },
      }),
  };
  const correo: any = {
    enviarAviso: async (a: AvisoDocumento) => {
      if (fallaPara && a.trabajador.includes(fallaPara)) throw new Error('rechazado');
      enviados.push(a);
    },
  };
  return { caso: new EvaluarVencimientosUseCase(prisma, correo), enviados, cambios };
}

const ACTIVO = { alertas: { activo: true, destinatarios: ['rrhh@empresa.cl'] } };

describe('EvaluarVencimientosUseCase', () => {
  it('apagado: no envía ni marca nada', async () => {
    const d = doc('d1', 20);
    const { caso, enviados, cambios } = montar({ alertas: { activo: false, destinatarios: ['a@b.cl'] } }, [alerta('a1', d, 30)]);
    expect(await caso.ejecutar('t', HOY)).toMatchObject({ enviados: 0, omitido: 'avisos apagados' });
    expect(enviados).toHaveLength(0);
    expect(cambios).toHaveLength(0);
  });

  it('un documento con varias alertas pendientes recibe UN solo correo y se cierran las demás', async () => {
    const d = doc('d1', 20);
    const { caso, enviados, cambios } = montar(ACTIVO, [alerta('a30', d, 30), alerta('a15', d, 15)]);
    expect(await caso.ejecutar('t', HOY)).toMatchObject({ enviados: 1, descartados: 0 });
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ para: ['rrhh@empresa.cl'], tipo: 'Examen preocupacional', diasRestantes: 20, critico: true });
    expect(cambios[0]).toMatchObject({ ids: ['a30', 'a15'], estado: 'ENVIADA' });
    expect(cambios[1]).toMatchObject({ documentoId: 'd1', estado: 'DESCARTADA' }); // los umbrales que faltaban
  });

  it('un documento ya vencido no genera correo: se descarta en silencio', async () => {
    const d = doc('d1', -3);
    const { caso, enviados, cambios } = montar(ACTIVO, [alerta('a1', d, 30)]);
    expect(await caso.ejecutar('t', HOY)).toMatchObject({ enviados: 0, descartados: 1 });
    expect(enviados).toHaveLength(0);
    expect(cambios).toEqual([{ ids: undefined, documentoId: 'd1', estado: 'DESCARTADA' }]);
  });

  it('si el envío falla, la alerta queda pendiente y el resto sigue', async () => {
    const malo = doc('d1', 10, { trabajador: { nombres: 'Falla', apellidos: 'X', cargo: null, instalacion: null } });
    const bueno = doc('d2', 12);
    const { caso, enviados, cambios } = montar(ACTIVO, [alerta('a1', malo, 30), alerta('a2', bueno, 30)], 'Falla');
    expect(await caso.ejecutar('t', HOY)).toMatchObject({ enviados: 1 });
    expect(enviados.map((e) => e.trabajador)).toEqual(['María Araya']);
    expect(cambios.every((c) => c.ids?.includes('a1') !== true && c.documentoId !== 'd1')).toBe(true);
  });

  it('sin destinatarios ni responsable no envía ni marca (saldrá cuando los haya)', async () => {
    const d = doc('d1', 10);
    const { caso, enviados, cambios } = montar({ alertas: { activo: true, destinatarios: [] } }, [alerta('a1', d, 30)]);
    expect(await caso.ejecutar('t', HOY)).toMatchObject({ enviados: 0 });
    expect(enviados).toHaveLength(0);
    expect(cambios).toHaveLength(0);
  });

  it('suma al responsable del documento sin repetir direcciones', async () => {
    const d = doc('d1', 5, { responsable: { email: 'rrhh@empresa.cl' } });
    const { caso, enviados } = montar(ACTIVO, [alerta('a1', d, 7)]);
    await caso.ejecutar('t', HOY);
    expect(enviados[0].para).toEqual(['rrhh@empresa.cl']);
  });

  it('trabajador desvinculado: no se le avisa y sus alertas se descartan', async () => {
    const d = doc('d1', 20);
    const { caso, enviados, cambios } = montar(ACTIVO, [alerta('a30', d, 30)], undefined, ['w1']);
    expect(await caso.ejecutar('t', HOY)).toMatchObject({ enviados: 0, descartados: 1 });
    expect(enviados).toHaveLength(0);
    expect(cambios[0]).toMatchObject({ documentoId: 'd1', estado: 'DESCARTADA' });
  });
});
