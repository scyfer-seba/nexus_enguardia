# Nexus Core · ENGUARDIA

Plataforma de gestión documental y de personal para una empresa de seguridad privada.
Controla la dotación de guardias, los documentos que exige la empresa y cada cliente
(contratos, OS10, cédula, EPP, capacitaciones), sus vencimientos y los avisos por correo.

## Funcionalidades

- **Personal**: fichas de trabajadores, ingresos, desvinculaciones y licencias médicas.
- **Control documental**: versiones de cada documento, vigencias y exigencias por cargo, cliente e instalación.
- **Panel**: quién puede prestar servicio, qué falta por requisito e informes de pendientes.
- **Avisos automáticos**: correos antes de cada vencimiento, sin duplicados ni acumulados.
- **Generador de contratos**: contrato y anexo en PDF a partir de plantillas Word, con lectura opcional de la cédula (OCR).
- **Liquidaciones, envíos y sistema de gestión**: carga mensual, envío de documentación a clientes y documentos firmados.

## Tecnologías

| Capa | Herramientas |
|---|---|
| API | NestJS 10, Prisma 5, Zod |
| Base de datos | PostgreSQL 16 con Row-Level Security (aislamiento por empresa) |
| Archivos | MinIO / S3, descargas por URL firmada con vencimiento |
| Web | React 18, Vite 5 |
| Documentos | LibreOffice (DOCX → PDF), Tesseract + PyMuPDF (OCR) |
| Despliegue | Docker Compose, Caddy (HTTPS automático) |

## Estructura

```
api/       API NestJS (módulos en src/modules, dominio en packages/domain, tests en test/)
web/       Aplicación React
db/        Roles iniciales de PostgreSQL
deploy/    Imágenes Docker, Compose de producción, Caddy y respaldos
```

## Desarrollo local

Requisitos: Docker, Node.js 22, LibreOffice y Python 3 con Tesseract (solo para contratos y OCR).

```bash
docker compose up -d                 # PostgreSQL y MinIO
cd api && cp .env.example .env && npm ci
npm run db:sql && npm run db:seed    # esquema y datos de ejemplo
npm run start:dev                    # API en http://localhost:3000
cd ../web && npm ci && npm run dev   # web en http://localhost:5173
```

Las plantillas de `api/plantillas/ejemplo/` traen datos ficticios; las reales se dejan en
`api/plantillas/` y no se versionan.

## Tests

```bash
cd api && npm test
```

## Seguridad

- Cada consulta corre con el `tenant_id` de la sesión y PostgreSQL filtra por RLS.
- Permisos por rol, cookie de sesión `HttpOnly` y `SameSite=Strict`, cabeceras CSP y HSTS.
- Ningún secreto vive en el repositorio: todo viene de variables de entorno.

## Producción

`deploy/docker-compose.prod.yml` levanta Caddy, API, PostgreSQL y MinIO en un solo servidor
Linux (x86 o ARM), con reinicio automático, límites de memoria, registros acotados y
respaldo diario cifrado.
