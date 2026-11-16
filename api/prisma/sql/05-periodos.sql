-- Documentos por período (asistencia, liquidaciones, Previred).
-- Idempotente. Aplicar con:  npm run db:sql:periodos
--
-- Un tipo "periódico" se pide una vez por mes: cada período es su PROPIO documento
-- (metadatos.periodo = 'AAAA-MM'), no una versión de otro. Las versiones quedan
-- para corregir/reemplazar el archivo del mismo período.
-- `exigencias_periodo` es el registro de lo que la plataforma pidió: se genera solo
-- el primer día hábil de cada mes. Una exigencia está pendiente mientras no exista
-- un documento del trabajador, tipo y período (no hay estado que mantener).

ALTER TABLE tipos_documento ADD COLUMN IF NOT EXISTS "periodico" boolean NOT NULL DEFAULT false;
UPDATE tipos_documento SET "periodico" = true WHERE clave IN ('asistencia', 'liquidacion', 'previred');

CREATE TABLE IF NOT EXISTS exigencias_periodo (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"        uuid NOT NULL REFERENCES tenants(id),
  "trabajadorId"    uuid NOT NULL REFERENCES trabajadores(id),
  "tipoDocumentoId" uuid NOT NULL REFERENCES tipos_documento(id),
  periodo           char(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  "createdAt"       timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("trabajadorId", "tipoDocumentoId", periodo)
);
CREATE INDEX IF NOT EXISTS exigencias_periodo_tenant_idx ON exigencias_periodo ("tenantId", periodo);

ALTER TABLE exigencias_periodo ENABLE ROW LEVEL SECURITY;
ALTER TABLE exigencias_periodo FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON exigencias_periodo;
CREATE POLICY tenant_isolation ON exigencias_periodo
  USING ("tenantId" = app_tenant())
  WITH CHECK ("tenantId" = app_tenant());

-- Un solo documento vivo por trabajador, tipo y período.
CREATE UNIQUE INDEX IF NOT EXISTS documentos_periodo_unico_idx
  ON documentos ("trabajadorId", "tipoDocumentoId", (metadatos ->> 'periodo'))
  WHERE "deletedAt" IS NULL AND metadatos ? 'periodo';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'enguardia_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON exigencias_periodo TO enguardia_app;
  END IF;
END $$;
