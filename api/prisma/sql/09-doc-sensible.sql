-- Permiso para abrir documentos de salud (licencias, exámenes): Ley 21.719, datos sensibles.
-- Idempotente. Aplicar con:  npm run db:sql:doc-sensible
INSERT INTO permisos (id, clave, grupo, nombre)
SELECT gen_random_uuid(), 'doc.sensible', 'Documentos', 'Abrir documentos de salud (licencias, exámenes)'
 WHERE NOT EXISTS (SELECT 1 FROM permisos WHERE clave = 'doc.sensible');
INSERT INTO rol_permisos ("rolId", "permisoId")
SELECT r.id, p.id FROM roles r, permisos p
 WHERE p.clave = 'doc.sensible' AND r.nombre IN ('Administrador', 'Recursos Humanos', 'Prevencionista')
   AND NOT EXISTS (SELECT 1 FROM rol_permisos x WHERE x."rolId" = r.id AND x."permisoId" = p.id);
