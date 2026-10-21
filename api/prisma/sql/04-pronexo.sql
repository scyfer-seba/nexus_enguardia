-- ENGUARDIA SPA — Pronexo (lista de trabajo independiente, sin enlace a
-- Documento/Trabajador — ver PRONEXO.md, ronda de desacople 29 sep 2026)
-- ---------------------------------------------------------------------------
-- Crea la tabla a mano (no `prisma migrate dev` — ver CLAUDE.md) y le aplica
-- el mismo patrón de RLS que 01-plataforma.sql / 02-modulos.sql / 03. Ejecutar,
-- y LUEGO `npx prisma generate` (con la API detenida).
--
-- Aplicar con:  npm run db:sql:pronexo

CREATE TABLE IF NOT EXISTS pronexo_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"      uuid NOT NULL REFERENCES tenants(id),
  persona         text NOT NULL,
  documento       text NOT NULL,
  categoria       text NOT NULL,
  estado          text NOT NULL DEFAULT 'PENDIENTE',
  "fechaLimite"   date,
  observacion     text,
  "creadoPorId"   uuid,
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "actualizadoAt" timestamptz NOT NULL DEFAULT now(),
  "deletedAt"     timestamptz
);
CREATE INDEX IF NOT EXISTS pronexo_items_tenant_estado_idx
  ON pronexo_items ("tenantId", "deletedAt", estado);

ALTER TABLE pronexo_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE pronexo_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pronexo_items
  USING ("tenantId" = app_tenant())
  WITH CHECK ("tenantId" = app_tenant());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'enguardia_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON pronexo_items TO enguardia_app;
  END IF;
END $$;
