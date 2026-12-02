-- Baja de módulos sin uso (2026-12-02): Auditorías, Generador de plantillas y Reportes.
-- Solo se quitan sus permisos (rol_permisos cae en cascada); las tablas quedan, vacías.
DELETE FROM permisos WHERE clave ~ '^(audit|gen|reporte)\.';
