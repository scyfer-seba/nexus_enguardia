-- EPP: la entrega vence a los 6 meses (antes 12). Se corre el vencimiento de los registros que ya tienen
-- emisión y se reprograman sus avisos contra la fecha nueva. Los registros sin fechas no se tocan.
BEGIN;

UPDATE tipos_documento SET "vigenciaMeses" = 6 WHERE clave = 'epp';

CREATE TEMP TABLE epp_mov ON COMMIT DROP AS
SELECT d.id, d."tenantId", (d."fechaEmision" + interval '6 months')::date AS vence, td."diasAlerta"
  FROM documentos d JOIN tipos_documento td ON td.id = d."tipoDocumentoId"
 WHERE td.clave = 'epp' AND d."deletedAt" IS NULL AND d."fechaEmision" IS NOT NULL;

UPDATE documentos d SET "fechaVencimiento" = m.vence FROM epp_mov m WHERE d.id = m.id;
UPDATE alertas a SET estado = 'DESCARTADA' FROM epp_mov m WHERE a."documentoId" = m.id AND a.estado = 'PENDIENTE';
INSERT INTO alertas (id, "tenantId", "documentoId", "diasAntes", "fechaObjetivo")
SELECT gen_random_uuid(), m."tenantId", m.id, x, m.vence - x FROM epp_mov m, unnest(m."diasAlerta") x
ON CONFLICT DO NOTHING;

COMMIT;
