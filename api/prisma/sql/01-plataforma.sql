-- ENGUARDIA SPA — capa que Prisma no puede expresar
-- ---------------------------------------------------------------------------
-- Se ejecuta UNA VEZ, después de `prisma migrate dev`. No vive dentro de
-- prisma/migrations a propósito: Prisma ordena las carpetas por nombre y lo
-- aplicaría antes de crear las tablas.
-- Contiene lo que define la seguridad y el rendimiento reales del sistema:
-- aislamiento por tenant, estado derivado, búsqueda global y bitácora.

-- ═══ 1. Contexto de tenant ═════════════════════════════════════════════════
-- La API ejecuta `SET LOCAL app.tenant_id = '<uuid>'` al abrir cada
-- transacción. `LOCAL` es clave: el valor muere con la transacción y no puede
-- filtrarse a otra petición que reutilice la misma conexión del pool.

CREATE OR REPLACE FUNCTION app_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid;
$$;

-- ═══ 2. Row Level Security ═════════════════════════════════════════════════
-- FORCE se aplica también al dueño de la tabla. El rol de la aplicación
-- (enguardia_app) NO tiene BYPASSRLS; solo el rol de migraciones lo tiene.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'usuarios','roles','instalaciones','cargos','trabajadores',
    'tipos_documento','documentos','alertas','bitacora'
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

-- Las tablas hijas no llevan tenantId: heredan el aislamiento del padre.
ALTER TABLE documento_versiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE documento_versiones FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON documento_versiones
  USING (EXISTS (SELECT 1 FROM documentos d
                 WHERE d.id = documento_versiones."documentoId"
                   AND d."tenantId" = app_tenant()));

ALTER TABLE comentarios_documento ENABLE ROW LEVEL SECURITY;
ALTER TABLE comentarios_documento FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON comentarios_documento
  USING (EXISTS (SELECT 1 FROM documentos d
                 WHERE d.id = comentarios_documento."documentoId"
                   AND d."tenantId" = app_tenant()));

-- ═══ 2.b Privilegios del rol de aplicación ═════════════════════════════════
-- El rol enguardia_app lo crea el script de arranque de la base (00-roles.sql).
-- Aquí solo se ajustan privilegios, y de forma condicional para que la
-- migración no falle en entornos donde ese rol aún no exista.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'enguardia_app') THEN
    GRANT USAGE ON SCHEMA public TO enguardia_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO enguardia_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO enguardia_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO enguardia_app;

    -- La bitácora es de solo escritura y las versiones de archivo no se borran.
    REVOKE UPDATE, DELETE ON bitacora FROM enguardia_app;
    REVOKE DELETE ON documento_versiones FROM enguardia_app;
  END IF;
END $$;

-- ═══ 3. Estado del documento: derivado, nunca almacenado ═══════════════════
-- Un job que escribiera `estado = 'vencido'` produciría datos falsos entre
-- ejecuciones y bloquearía millones de filas cada noche. Aquí el estado es
-- siempre correcto al milisegundo y el job solo notifica.

CREATE OR REPLACE VIEW v_documento_estado AS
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

-- AISLAMIENTO A TRAVÉS DE LA VISTA.
--
-- Por omisión una vista se ejecuta con los privilegios de SU DUEÑO, no de
-- quien la consulta. El dueño aquí es eg_owner, que es superusuario del
-- contenedor, y los superusuarios ignoran Row Level Security incluso con
-- FORCE. Sin esta línea, `v_documento_estado` devolvía documentos de TODOS
-- los tenants a cualquiera que la consultara, y como el listado, el panel y
-- el buscador leen de ella, el aislamiento se perdía justo donde más se usa.
--
-- Con security_invoker las políticas se evalúan como enguardia_app, que no es
-- dueño ni superusuario, así que RLS vuelve a aplicarse. Requiere PostgreSQL
-- 15 o superior; el compose usa 16.
--
-- Hoy, con un solo tenant, no se nota. Se notaría el día que entre la segunda
-- empresa, y entonces sería una fuga de datos laborales entre clientes.
ALTER VIEW v_documento_estado SET (security_invoker = true);

-- Índice parcial: el dashboard solo consulta la ventana próxima, no el archivo
-- histórico completo. Reduce el índice a una fracción de su tamaño.
CREATE INDEX documentos_ventana_vencimiento_idx
  ON documentos ("tenantId", "fechaVencimiento")
  WHERE "deletedAt" IS NULL AND "fechaVencimiento" IS NOT NULL;

CREATE INDEX documentos_trabajador_vivos_idx
  ON documentos ("tenantId", "trabajadorId")
  WHERE "deletedAt" IS NULL;

-- ═══ 4. Buscador global ════════════════════════════════════════════════════
-- `unaccent` resuelve el problema real del castellano: "Muñoz" debe aparecer
-- al escribir "munoz", y "Cáceres" al escribir "caceres".

CREATE OR REPLACE FUNCTION inmutable_unaccent(text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT public.unaccent('public.unaccent', $1);
$$;

ALTER TABLE trabajadores
  ADD COLUMN IF NOT EXISTS busqueda tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', inmutable_unaccent(coalesce(nombres,''))), 'A') ||
    setweight(to_tsvector('simple', inmutable_unaccent(coalesce(apellidos,''))), 'A') ||
    setweight(to_tsvector('simple', replace(coalesce(rut,''), '.', '')), 'A') ||
    setweight(to_tsvector('simple', inmutable_unaccent(coalesce(email,''))), 'C')
  ) STORED;

CREATE INDEX trabajadores_busqueda_idx ON trabajadores USING GIN (busqueda);

-- Prefijos y errores de tipeo ("costanea" → "Costanera") en nombres de
-- documento e instalación.
CREATE INDEX documentos_nombre_trgm_idx ON documentos USING GIN (nombre gin_trgm_ops);
CREATE INDEX instalaciones_nombre_trgm_idx ON instalaciones USING GIN (nombre gin_trgm_ops);

-- ═══ 5. Bitácora particionada por mes ══════════════════════════════════════
-- Crece más rápido que cualquier otra tabla. Particionar permite archivar o
-- comprimir meses antiguos con un DETACH instantáneo, sin DELETE masivo.

-- (Prisma crea `bitacora` normal; aquí se convierte a particionada.)
ALTER TABLE bitacora RENAME TO bitacora_legacy;

CREATE TABLE bitacora (LIKE bitacora_legacy INCLUDING DEFAULTS INCLUDING CONSTRAINTS)
  PARTITION BY RANGE ("createdAt");

CREATE OR REPLACE FUNCTION crear_particion_bitacora(mes date) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE nombre text := 'bitacora_' || to_char(mes, 'YYYY_MM');
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF bitacora FOR VALUES FROM (%L) TO (%L)',
    nombre, date_trunc('month', mes), date_trunc('month', mes) + interval '1 month');
END $$;

SELECT crear_particion_bitacora(CURRENT_DATE);
SELECT crear_particion_bitacora((CURRENT_DATE + interval '1 month')::date);
SELECT crear_particion_bitacora((CURRENT_DATE + interval '2 months')::date);
DROP TABLE bitacora_legacy;

-- La clave primaria de una tabla particionada debe incluir la clave de
-- partición. `id` sigue siendo único en la práctica (uuid v4).
ALTER TABLE bitacora ADD PRIMARY KEY (id, "createdAt");

ALTER TABLE bitacora ENABLE ROW LEVEL SECURITY;
ALTER TABLE bitacora FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bitacora
  USING ("tenantId" = app_tenant()) WITH CHECK ("tenantId" = app_tenant());
CREATE INDEX bitacora_tenant_fecha_idx ON bitacora ("tenantId", "createdAt" DESC);

-- ═══ 6. Integridad del versionado ══════════════════════════════════════════
-- Impide que un bug de aplicación deje `versionActual` apuntando a una
-- versión inexistente o retroceda el contador.

CREATE OR REPLACE FUNCTION sincronizar_version_documento() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE documentos
     SET "versionActual" = GREATEST("versionActual", NEW.version),
         "updatedAt" = now()
   WHERE id = NEW."documentoId";
  RETURN NEW;
END $$;

CREATE TRIGGER trg_sincronizar_version
AFTER INSERT ON documento_versiones
FOR EACH ROW EXECUTE FUNCTION sincronizar_version_documento();

-- Una versión no se modifica jamás.
CREATE RULE documento_versiones_sin_update AS
  ON UPDATE TO documento_versiones DO INSTEAD NOTHING;
