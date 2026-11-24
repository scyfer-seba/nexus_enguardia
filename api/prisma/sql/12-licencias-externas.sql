-- Licencias de personas que NO se crean como trabajador en Nexus: solo para el aviso de término.
BEGIN;
ALTER TABLE licencias_medicas ALTER COLUMN "trabajadorId" DROP NOT NULL;
ALTER TABLE licencias_medicas ADD COLUMN IF NOT EXISTS rut text;
ALTER TABLE licencias_medicas ADD COLUMN IF NOT EXISTS nombre text;
ALTER TABLE licencias_medicas ADD COLUMN IF NOT EXISTS "storageKey" text;  -- PDF cuando no hay documento en una ficha
ALTER TABLE licencias_medicas DROP CONSTRAINT IF EXISTS licencias_persona;
ALTER TABLE licencias_medicas ADD CONSTRAINT licencias_persona CHECK ("trabajadorId" IS NOT NULL OR (nombre IS NOT NULL AND rut IS NOT NULL));
COMMIT;
