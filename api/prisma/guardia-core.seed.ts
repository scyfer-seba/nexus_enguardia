/**
 * Semilla compartida de Guardia Core: reglas legales (jornada máxima semanal).
 *
 * Se cargan con `requiereRevision: true` y la marca `⚠ VERIFICAR` en la
 * referencia legal. No se dan por aprobadas: hasta que la asesoría jurídica
 * las valide, `resolverRegla` las trata como no disponibles.
 *
 * La usan `seed.ts` (desarrollo) y `seed-produccion.ts` (instalación real).
 *
 * Nota: esto ya NO tiene pantalla ni endpoint propio (se quitaron, ver
 * GUARDIA-CORE.md ronda 16 sep) — sigue vivo solo porque `generador` lo
 * consume internamente para congelar qué regla aplicó al emitir un
 * documento. El módulo de Retención se eliminó por completo (código, tablas
 * y permisos); por eso esta semilla ya no siembra plazos de retención.
 */
import type { PrismaClient } from '@prisma/client';

const d = (iso: string) => new Date(`${iso}T00:00:00`);

/** Tramos reales de la jornada máxima semanal — Ley 21.561. */
const JORNADA_MAX_SEMANAL = [
  { horas: 45, desde: '2000-01-01', hasta: '2024-04-25' },
  { horas: 44, desde: '2024-04-26', hasta: '2026-04-25' },
  { horas: 42, desde: '2026-04-26', hasta: '2028-04-25' },
  { horas: 40, desde: '2028-04-26', hasta: null as string | null },
];

export async function sembrarGuardiaCore(db: PrismaClient): Promise<void> {
  const yaHayJornada = await db.reglaLegal.count({ where: { codigo: 'JORNADA_MAX_SEMANAL', tenantId: null } });
  if (yaHayJornada === 0) {
    await db.reglaLegal.createMany({
      data: JORNADA_MAX_SEMANAL.map((t) => ({
        tenantId: null,
        codigo: 'JORNADA_MAX_SEMANAL',
        valor: { horas: t.horas, unidad: 'horas/semana' },
        vigenteDesde: d(t.desde),
        vigenteHasta: t.hasta ? d(t.hasta) : null,
        requiereRevision: true,
        referenciaLegal: 'Ley 21.561 ⚠ VERIFICAR',
      })),
    });
  }

  console.log(`Guardia Core: ${JORNADA_MAX_SEMANAL.length} tramos de JORNADA_MAX_SEMANAL (⚠ VERIFICAR).`);
}
