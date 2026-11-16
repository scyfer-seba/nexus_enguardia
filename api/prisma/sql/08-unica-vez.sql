-- Plan de emergencia PF y entrega de RIOHS se revisan UNA vez: permanentes.
-- vigenciaMeses en NULL: si no, la carga calcula sola un vencimiento a 12 meses.
-- Idempotente. Aplicar con:  npm run db:sql:unica-vez
UPDATE tipos_documento SET "requiereVencimiento" = false, "vencimientoOpcional" = false, "diasAlerta" = '{}', "vigenciaMeses" = NULL
 WHERE clave IN ('emergencia', 'riohs');
UPDATE alertas a SET estado = 'DESCARTADA'
  FROM documentos d JOIN tipos_documento td ON td.id = d."tipoDocumentoId"
 WHERE a."documentoId" = d.id AND a.estado = 'PENDIENTE' AND td.clave IN ('emergencia', 'riohs');
UPDATE documentos d SET "fechaVencimiento" = NULL
  FROM tipos_documento td
 WHERE td.id = d."tipoDocumentoId" AND td.clave IN ('emergencia', 'riohs') AND d."fechaVencimiento" IS NOT NULL;
