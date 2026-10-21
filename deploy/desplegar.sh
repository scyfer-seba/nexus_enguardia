#!/usr/bin/env bash
# Despliegue. Idempotente: se puede correr las veces que haga falta.
set -euo pipefail
cd "$(dirname "$0")"

# Carga .env.production al entorno de ESTE script (no solo al de los
# contenedores). Sin esto, `${DOMINIO:-localhost}` de la comprobación final
# nunca veía el dominio real, porque nadie lo había exportado antes de correr
# el script — el chequeo de salud llevaba meses probando contra "localhost"
# sin que nadie lo notara, porque de todas formas fallaba en silencio y el
# script seguía dando el despliegue por bueno.
if [[ -f .env.production ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env.production
  set +a
else
  echo "✗ No encuentro .env.production en $(pwd)" >&2
  exit 1
fi

# --env-file en cada invocación: es lo que permite que docker-compose.prod.yml
# resuelva ${DOMINIO}, ${S3_USER}, etc. al nivel del propio archivo compose.
# `env_file:` dentro de un servicio NO hace esto — solo inyecta el .env al
# contenedor tal cual, sin interpretar nada dentro de él.
DC=(docker compose -f docker-compose.prod.yml --env-file .env.production)

echo "▸ Trayendo cambios"
git pull --ff-only

echo "▸ Construyendo imágenes"
"${DC[@]}" build

echo "▸ Migraciones"
# Se aplican ANTES de levantar la versión nueva y deben ser compatibles hacia
# atrás: durante unos segundos conviven código viejo y esquema nuevo. Por eso
# nunca se renombra ni se borra una columna en el mismo despliegue que la deja
# de usar; se hace en dos entregas separadas.
"${DC[@]}" run --rm api npx prisma migrate deploy

echo "▸ Levantando servicios"
"${DC[@]}" up -d --remove-orphans

echo "▸ Esperando a que la API responda"
for i in $(seq 1 30); do
  if curl -fsS "https://${DOMINIO:-localhost}/api/salud" >/dev/null 2>&1; then
    echo "▸ Arriba y respondiendo"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done

echo "✗ La API no respondió en 60 s. Revisa: docker compose -f docker-compose.prod.yml --env-file .env.production logs api"
exit 1
