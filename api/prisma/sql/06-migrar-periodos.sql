-- Migración ÚNICA (3-nov-2026): cada versión con nota «Período MMM. AAAA» de un tipo periódico
-- (hoy solo asistencia) pasa a ser su propio documento del período. Respaldo previo:
-- %USERPROFILE%\ENGUARDIA-respaldos\pre-periodos-2026-11-03.dump
-- `documento_versiones` es inmutable (regla sin UPDATE): las versiones se COPIAN al documento
-- nuevo y se borran las viejas, con el mismo archivo (storageKey) y el mismo hash.
-- Idempotente: lo ya migrado tiene metadatos.periodo y no se vuelve a tocar.
BEGIN;
SELECT set_config('app.tenant_id', 'f1c23548-8535-4ae8-9098-7a44da0095a1', true);

CREATE TEMP TABLE m ON COMMIT DROP AS
SELECT d.id AS viejo, d."tenantId", d."trabajadorId", d."tipoDocumentoId", d."responsableId", ti.nombre AS tipo_nombre,
       substr(v.nota, 9, 3) AS mes, substr(v.nota, 14, 4) AS anio,
       v.id AS vid, v.version AS vver, v.mime, v."tamanoBytes", v."hashSha256", v.nota, v."subidoPorId", v."subidoAt", v."storageKey"
  FROM documentos d
  JOIN tipos_documento ti ON ti.id = d."tipoDocumentoId" AND ti.periodico
  JOIN documento_versiones v ON v."documentoId" = d.id
 WHERE d."deletedAt" IS NULL AND NOT d.metadatos ? 'periodo'
   AND d."tenantId" = 'f1c23548-8535-4ae8-9098-7a44da0095a1'
   AND v.nota ~ '^Período (ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\. \d{4}';

CREATE TEMP TABLE nuevo ON COMMIT DROP AS
SELECT DISTINCT ON (viejo, anio, mes) gen_random_uuid() AS nid, viejo, anio, mes,
       anio || '-' || lpad((array_position(ARRAY['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'], mes))::text, 2, '0') AS periodo,
       "tenantId", "trabajadorId", "tipoDocumentoId", "responsableId", tipo_nombre
  FROM m ORDER BY viejo, anio, mes;

INSERT INTO documentos (id, "tenantId", "trabajadorId", "tipoDocumentoId", nombre, "responsableId", metadatos, "updatedAt")
SELECT nid, "tenantId", "trabajadorId", "tipoDocumentoId", tipo_nombre || ' · ' || mes || '. ' || anio, "responsableId",
       jsonb_build_object('periodo', periodo, 'origen', 'migracion-periodos'), now()
  FROM nuevo;

INSERT INTO documento_versiones (id, "documentoId", version, "storageKey", mime, "tamanoBytes", "hashSha256", nota, "subidoPorId", "subidoAt")
SELECT gen_random_uuid(), n.nid, row_number() OVER (PARTITION BY m.viejo, m.anio, m.mes ORDER BY m.vver), m."storageKey", m.mime, m."tamanoBytes", m."hashSha256", m.nota, m."subidoPorId", m."subidoAt"
  FROM m JOIN nuevo n ON n.viejo = m.viejo AND n.anio = m.anio AND n.mes = m.mes;

DELETE FROM documento_versiones WHERE id IN (SELECT vid FROM m);

-- Los documentos viejos que quedaron sin versiones eran solo el contenedor.
UPDATE documentos SET "deletedAt" = now()
 WHERE id IN (SELECT DISTINCT viejo FROM m)
   AND NOT EXISTS (SELECT 1 FROM documento_versiones v WHERE v."documentoId" = documentos.id);

INSERT INTO bitacora (id, "tenantId", accion, entidad, "datosDespues")
SELECT gen_random_uuid(), 'f1c23548-8535-4ae8-9098-7a44da0095a1', 'MIGRACION documentos por periodo', 'documentos',
       jsonb_build_object('documentosNuevos', (SELECT count(*) FROM nuevo), 'versionesMovidas', (SELECT count(*) FROM m))
 WHERE EXISTS (SELECT 1 FROM m);

SELECT (SELECT count(*) FROM nuevo) AS documentos_nuevos, (SELECT count(*) FROM m) AS versiones_movidas;
COMMIT;
