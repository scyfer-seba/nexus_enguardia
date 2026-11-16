-- ENGUARDIA SPA — «Cargar información»: envío de archivos entre usuarios (módulo `envios`).
-- El archivo vive en el bucket bajo `envios/` y se borra (archivo y fila) cuando el destinatario
-- termina de descargarlo. A propósito NO hay copia: el respaldo diario excluye `envios/`.
-- Sin modelo Prisma: se usa SQL directo (ver CLAUDE.md, no `prisma db push`).
-- Aplicar con:  npm run db:sql:envios

CREATE TABLE IF NOT EXISTS envios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"       uuid NOT NULL REFERENCES tenants(id),
  "remitenteId"    uuid NOT NULL,
  "destinatarioId" uuid NOT NULL,
  nombre           text NOT NULL,
  mime             text NOT NULL,
  "tamanoBytes"    bigint NOT NULL,
  "objectKey"      text NOT NULL,
  confirmado       boolean NOT NULL DEFAULT false,
  "createdAt"      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS envios_destinatario_idx ON envios ("tenantId", "destinatarioId");
CREATE INDEX IF NOT EXISTS envios_remitente_idx ON envios ("tenantId", "remitenteId");

ALTER TABLE envios ENABLE ROW LEVEL SECURITY;
ALTER TABLE envios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON envios;
CREATE POLICY tenant_isolation ON envios USING ("tenantId" = app_tenant()) WITH CHECK ("tenantId" = app_tenant());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'enguardia_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON envios TO enguardia_app;
  END IF;
END $$;

-- Permiso `envio.usar`, para TODOS los roles (lo puede usar cualquier usuario).
INSERT INTO permisos (id, clave, grupo, nombre)
SELECT gen_random_uuid(), 'envio.usar', 'Envíos', 'Enviar y recibir archivos'
WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE clave = 'envio.usar');
INSERT INTO rol_permisos ("rolId", "permisoId")
SELECT r.id, p.id FROM roles r CROSS JOIN permisos p
WHERE p.clave = 'envio.usar'
  AND NOT EXISTS (SELECT 1 FROM rol_permisos rp WHERE rp."rolId" = r.id AND rp."permisoId" = p.id);
