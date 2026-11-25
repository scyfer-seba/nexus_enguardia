-- Cédula de identidad: un solo tipo («carnet»), exigido a todo trabajador vigente (lo pide RRHH).
-- `tipos_documento.obligatorio` pasa a significar «se le pide a todos», además de lo que pidan cargo e instalación.
-- Los documentos del tipo duplicado que dejó la importación de Pronexo («pronexo_cedula») pasan a «carnet».
BEGIN;

UPDATE documentos d SET "tipoDocumentoId" = c.id
  FROM tipos_documento p
  JOIN tipos_documento c ON c."tenantId" = p."tenantId" AND c.clave = 'carnet'
 WHERE p.clave = 'pronexo_cedula' AND d."tipoDocumentoId" = p.id;

UPDATE cargos SET "tiposObligatorios" = array_remove(array_replace("tiposObligatorios", 'pronexo_cedula', 'carnet'), NULL)
 WHERE 'pronexo_cedula' = ANY("tiposObligatorios");

UPDATE tipos_documento SET activo = false WHERE clave = 'pronexo_cedula';

UPDATE tipos_documento
   SET nombre = 'Cédula de identidad', categoria = 'RRHH', obligatorio = true, "requiereVencimiento" = true
 WHERE clave = 'carnet';

COMMIT;
