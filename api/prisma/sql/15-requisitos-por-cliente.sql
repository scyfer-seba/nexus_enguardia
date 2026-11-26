-- Exigencias documentales ordenadas (análisis 2026-11-26):
-- base ENGUARDIA a todo trabajador; PF Alimentos y Nuevos Aires piden lo suyo en todas sus instalaciones.
BEGIN;
UPDATE tipos_documento SET obligatorio = true
 WHERE clave IN ('contrato','anexo_vinculacion','carnet','epp','riohs','irl','pts','extintores','minsal','iper');
UPDATE tipos_documento SET "instalacionesSolicitan" = '{}' WHERE clave = 'contrato';
UPDATE tipos_documento td SET "instalacionesSolicitan" =
  (SELECT COALESCE(array_agg(i.id::text), '{}') FROM instalaciones i WHERE i."tenantId" = td."tenantId" AND i.cliente = 'PF Alimentos' AND i."deletedAt" IS NULL)
 WHERE clave IN ('emergencia','examenes');
UPDATE tipos_documento td SET "instalacionesSolicitan" =
  (SELECT COALESCE(array_agg(i.id::text), '{}') FROM instalaciones i WHERE i."tenantId" = td."tenantId" AND i.cliente = 'Nuevos Aires' AND i."deletedAt" IS NULL)
 WHERE clave IN ('charla_acceso','pgrd','ptpr');
-- OS10: solo lo exige el cargo Guardia de Seguridad (los supervisores no lo requieren).
UPDATE tipos_documento SET obligatorio = false WHERE clave = 'os10';
COMMIT;
