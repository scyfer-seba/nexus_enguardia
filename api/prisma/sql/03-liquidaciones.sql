-- ENGUARDIA SPA — Liquidaciones de sueldo (módulo independiente de documentos)
-- ---------------------------------------------------------------------------
-- Crea las tablas a mano (no `prisma migrate dev`: no hay historial de
-- migraciones en este proyecto — ver CLAUDE.md) y les aplica el mismo patrón
-- de RLS que 01-plataforma.sql / 02-modulos.sql. Ejecutar, y LUEGO
-- `npx prisma generate` (con la API detenida) para que el cliente coincida.
--
-- Aplicar con:  npm run db:sql:liquidaciones

CREATE TABLE IF NOT EXISTS lotes_liquidacion (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"    uuid NOT NULL REFERENCES tenants(id),
  nombre        text NOT NULL,
  "creadoPorId" uuid,
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  "deletedAt"   timestamptz
);
CREATE INDEX IF NOT EXISTS lotes_liquidacion_tenant_borrado_idx
  ON lotes_liquidacion ("tenantId", "deletedAt");
-- Único por nombre solo entre los lotes ACTIVOS: un UNIQUE plano en
-- ("tenantId", nombre) bloquea para siempre un nombre que ya se usó y se
-- borró (baja lógica), porque el índice no distingue by `deletedAt`. Con
-- `WHERE "deletedAt" IS NULL` sí se puede reutilizar el nombre de un lote
-- eliminado. (Bug real: pasó en producción el 16 sep 2026 — ver GUARDIA-CORE.md.)
CREATE UNIQUE INDEX IF NOT EXISTS lotes_liquidacion_tenant_nombre_activo_idx
  ON lotes_liquidacion ("tenantId", nombre) WHERE "deletedAt" IS NULL;

CREATE TABLE IF NOT EXISTS archivos_liquidacion (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"      uuid NOT NULL REFERENCES tenants(id),
  "loteId"        uuid NOT NULL REFERENCES lotes_liquidacion(id) ON DELETE CASCADE,
  "nombreArchivo" text NOT NULL,
  "mimeArchivo"   text NOT NULL,
  "pesoBytes"     integer NOT NULL,
  "objectKey"     text NOT NULL,
  "subidoPorId"   uuid,
  "createdAt"     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS archivos_liquidacion_lote_idx
  ON archivos_liquidacion ("tenantId", "loteId");

ALTER TABLE lotes_liquidacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE lotes_liquidacion FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lotes_liquidacion
  USING ("tenantId" = app_tenant())
  WITH CHECK ("tenantId" = app_tenant());

ALTER TABLE archivos_liquidacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE archivos_liquidacion FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON archivos_liquidacion
  USING ("tenantId" = app_tenant())
  WITH CHECK ("tenantId" = app_tenant());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'enguardia_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON lotes_liquidacion, archivos_liquidacion TO enguardia_app;
  END IF;
END $$;

-- Permisos nuevos en el catálogo global + otorgados al rol Administrador de
-- cada tenant (que siempre tiene todos). Otros roles se ajustan desde
-- Administración → Roles y permisos, como cualquier otro permiso.
INSERT INTO permisos (id, clave, grupo, nombre) VALUES
  (gen_random_uuid(), 'liq.ver', 'Liquidaciones', 'Ver liquidaciones'),
  (gen_random_uuid(), 'liq.crear', 'Liquidaciones', 'Crear lotes y cargar archivos'),
  (gen_random_uuid(), 'liq.eliminar', 'Liquidaciones', 'Eliminar archivos y lotes')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO rol_permisos ("rolId", "permisoId")
SELECT r.id, p.id
FROM roles r
CROSS JOIN permisos p
WHERE r.sistema = true
  AND p.clave IN ('liq.ver', 'liq.crear', 'liq.eliminar')
ON CONFLICT DO NOTHING;
