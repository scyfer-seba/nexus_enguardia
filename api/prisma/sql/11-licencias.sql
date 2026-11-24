-- Licencias médicas: registro con aviso por correo el último día hábil antes del término.
-- El PDF queda como documento «licencia» del trabajador (dato sensible); aquí van fechas y aviso.
BEGIN;
CREATE TABLE IF NOT EXISTS licencias_medicas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"      uuid NOT NULL REFERENCES tenants(id),
  "trabajadorId"  uuid NOT NULL REFERENCES trabajadores(id),
  "documentoId"   uuid REFERENCES documentos(id),
  folio           text,
  "fechaEmision"  date NOT NULL,
  "fechaInicio"   date NOT NULL,
  dias            int  NOT NULL CHECK (dias BETWEEN 1 AND 366),
  "fechaTermino"  date NOT NULL CHECK ("fechaTermino" >= "fechaInicio"),
  "avisarAId"     uuid NOT NULL REFERENCES usuarios(id),
  "fechaAviso"    date NOT NULL,
  "avisoEstado"   text NOT NULL DEFAULT 'PENDIENTE',   -- PENDIENTE | ENVIADO | DESCARTADO
  "avisadoAt"     timestamptz,
  "creadoPorId"   uuid REFERENCES usuarios(id),
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "deletedAt"     timestamptz
);
CREATE INDEX IF NOT EXISTS licencias_aviso ON licencias_medicas ("tenantId", "avisoEstado", "fechaAviso");
CREATE UNIQUE INDEX IF NOT EXISTS licencias_folio ON licencias_medicas ("tenantId", folio) WHERE folio IS NOT NULL AND "deletedAt" IS NULL;
ALTER TABLE licencias_medicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE licencias_medicas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON licencias_medicas;
CREATE POLICY tenant_isolation ON licencias_medicas USING ("tenantId" = app_tenant()) WITH CHECK ("tenantId" = app_tenant());
GRANT SELECT, INSERT, UPDATE ON licencias_medicas TO enguardia_app;

-- El aviso de licencias lo da este módulo: el tipo «licencia» deja de programar alertas genéricas (3 y 1 día).
UPDATE tipos_documento SET "diasAlerta" = '{}' WHERE clave = 'licencia';
UPDATE alertas a SET estado = 'DESCARTADA' FROM documentos d JOIN tipos_documento t ON t.id = d."tipoDocumentoId"
 WHERE a."documentoId" = d.id AND t.clave = 'licencia' AND a.estado = 'PENDIENTE';
COMMIT;
