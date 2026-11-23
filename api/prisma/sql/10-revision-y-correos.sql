-- ═══ 10. Documentos de prevención con «revisión» (no vencen) + registro de correos ═══
-- Idempotente. Aplicar con: npm run db:sql:revision

BEGIN;

-- 1) Tipos de «revisión»: la fecha es una sugerencia para el prevencionista, NO un vencimiento.
ALTER TABLE tipos_documento ADD COLUMN IF NOT EXISTS "esRevision" boolean NOT NULL DEFAULT false;
ALTER TABLE documentos      ADD COLUMN IF NOT EXISTS "fechaRevision" date;

UPDATE tipos_documento
   SET "esRevision" = true, "requiereVencimiento" = false, "vencimientoOpcional" = false, "diasAlerta" = '{}'
 WHERE clave IN ('charla_acceso','examenes','extintores','iper','irl','minsal','pgrd','ptpr','pts');
-- vigenciaMeses se conserva: ahora es el intervalo sugerido de revisión (CDI 6, resto 12, exámenes sin plazo fijo).

-- EPP: único de prevención que vence, 12 meses.
UPDATE tipos_documento SET "requiereVencimiento" = true, "vigenciaMeses" = 12 WHERE clave = 'epp';

-- La fecha que tenían pasa a ser fecha de revisión; ya no vencen.
UPDATE documentos d
   SET "fechaRevision" = d."fechaVencimiento", "fechaVencimiento" = NULL
  FROM tipos_documento t
 WHERE t.id = d."tipoDocumentoId" AND t."esRevision" AND d."fechaVencimiento" IS NOT NULL;

-- Sin avisos por correo de vencimiento para ellos.
UPDATE alertas a SET estado = 'DESCARTADA'
  FROM documentos d JOIN tipos_documento t ON t.id = d."tipoDocumentoId"
 WHERE a."documentoId" = d.id AND a.estado = 'PENDIENTE' AND t."esRevision";

-- La vista expande d.* al crearse: hay que recrearla para que traiga fechaRevision.
DROP VIEW IF EXISTS v_documento_estado;
CREATE VIEW v_documento_estado AS
SELECT
  d.*,
  (d."fechaVencimiento" - CURRENT_DATE) AS dias_restantes,
  CASE
    WHEN d."fechaVencimiento" IS NULL                  THEN 'PERMANENTE'
    WHEN d."fechaVencimiento" <  CURRENT_DATE          THEN 'VENCIDO'
    WHEN d."fechaVencimiento" =  CURRENT_DATE          THEN 'VENCE_HOY'
    WHEN d."fechaVencimiento" <= CURRENT_DATE + 7      THEN 'CRITICO'
    WHEN d."fechaVencimiento" <= CURRENT_DATE + 30     THEN 'POR_VENCER'
    ELSE 'VIGENTE'
  END AS estado
FROM documentos d
WHERE d."deletedAt" IS NULL;
ALTER VIEW v_documento_estado SET (security_invoker = true);
GRANT SELECT ON v_documento_estado TO enguardia_app;

-- 2) Registro de todo correo que sale de la plataforma (módulo «Correos», solo administrador).
CREATE TABLE IF NOT EXISTS correos_enviados (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"    uuid NOT NULL REFERENCES tenants(id),
  "createdAt"   timestamptz NOT NULL DEFAULT now(),
  tipo          text NOT NULL,              -- AVISO | PRUEBA | MANUAL
  para          text[] NOT NULL,
  asunto        text NOT NULL,
  documento     text,                       -- nombre del tipo de documento, si aplica
  trabajador    text,
  "documentoId" uuid,
  estado        text NOT NULL,              -- ENVIADO | ERROR | SIN_SMTP
  error         text
);
CREATE INDEX IF NOT EXISTS correos_enviados_tenant_fecha ON correos_enviados ("tenantId", "createdAt" DESC);
ALTER TABLE correos_enviados ENABLE ROW LEVEL SECURITY;
ALTER TABLE correos_enviados FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON correos_enviados;
CREATE POLICY tenant_isolation ON correos_enviados USING ("tenantId" = app_tenant()) WITH CHECK ("tenantId" = app_tenant());
GRANT SELECT, INSERT ON correos_enviados TO enguardia_app;

COMMIT;
