-- ENGUARDIA SPA — Guardia Core: capa que Prisma no puede expresar
-- ---------------------------------------------------------------------------
-- Se ejecuta DESPUÉS de 01-plataforma.sql, una vez creadas las tablas de los
-- seis módulos nuevos con `prisma migrate dev`. Mismo criterio que el archivo
-- anterior: aislamiento por tenant como garantía de la base, no del código.
--
-- Aplicar con:  npm run db:sql:modulos

-- ═══ 1. Row Level Security de las tablas con tenantId ══════════════════════
-- Idéntico patrón a 01-plataforma.sql: ENABLE + FORCE + política de igualdad
-- contra app_tenant(). enguardia_app no tiene BYPASSRLS.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'procesos_sgi','documentos_sgi','auditorias',
    'plantillas','documentos_generados',
    'solicitudes_supresion','bitacora_retencion'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($f$
      CREATE POLICY tenant_isolation ON %I
        USING ("tenantId" = app_tenant())
        WITH CHECK ("tenantId" = app_tenant())
    $f$, t);
  END LOOP;
END $$;

-- ═══ 2. Tablas hijas sin tenantId: heredan el aislamiento del padre ═══════

ALTER TABLE requisitos_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE requisitos_auditoria FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON requisitos_auditoria
  USING (EXISTS (SELECT 1 FROM auditorias a
                 WHERE a.id = requisitos_auditoria."auditoriaId"
                   AND a."tenantId" = app_tenant()));

ALTER TABLE requisito_auditoria_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE requisito_auditoria_documentos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON requisito_auditoria_documentos
  USING (EXISTS (SELECT 1 FROM requisitos_auditoria r
                 JOIN auditorias a ON a.id = r."auditoriaId"
                 WHERE r.id = requisito_auditoria_documentos."requisitoId"
                   AND a."tenantId" = app_tenant()));

ALTER TABLE plantilla_versiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE plantilla_versiones FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON plantilla_versiones
  USING (EXISTS (SELECT 1 FROM plantillas p
                 WHERE p.id = plantilla_versiones."plantillaId"
                   AND p."tenantId" = app_tenant()));

-- ═══ 3. Motor legal: regla del sistema (tenantId NULL) + regla del tenant ═
-- La API lee tanto la regla común como la propia; solo puede ESCRIBIR reglas
-- de su tenant. Las reglas del sistema las carga la semilla, que corre como
-- dueño y no pasa por RLS.

ALTER TABLE reglas_legales ENABLE ROW LEVEL SECURITY;
ALTER TABLE reglas_legales FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON reglas_legales
  USING ("tenantId" IS NULL OR "tenantId" = app_tenant())
  WITH CHECK ("tenantId" = app_tenant());

-- `reglas_retencion` es catálogo global, como `permisos`: no lleva tenantId ni
-- RLS. Se administra desde la semilla.

-- ═══ 4. Privilegios del rol de aplicación ════════════════════════════════
-- Mismo bloque condicional que 01-plataforma.sql: no falla si el rol aún no
-- existe (entornos donde la API corre como dueño).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'enguardia_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      procesos_sgi, documentos_sgi, auditorias, requisitos_auditoria,
      requisito_auditoria_documentos, reglas_legales, reglas_retencion,
      plantillas, plantilla_versiones, documentos_generados,
      solicitudes_supresion, bitacora_retencion
    TO enguardia_app;

    -- La bitácora de retención es la evidencia de quién aprobó y ejecutó cada
    -- purga: solo se inserta, nunca se corrige ni se borra.
    REVOKE UPDATE, DELETE ON bitacora_retencion FROM enguardia_app;
  END IF;
END $$;

-- ═══ 5. Índices que el dashboard de cumplimiento consulta ════════════════

-- Auditorías abiertas ordenadas por fecha: la vista "próximas auditorías".
CREATE INDEX auditorias_abiertas_idx
  ON auditorias ("tenantId", fecha)
  WHERE cerrada = false;

-- Documentos SGI que exigen atención (revisión próxima o no conformes).
CREATE INDEX documentos_sgi_revision_idx
  ON documentos_sgi ("tenantId", "fechaRevision")
  WHERE estado IN ('VIGENTE', 'PROXIMO_A_REVISION', 'NO_CONFORME');
