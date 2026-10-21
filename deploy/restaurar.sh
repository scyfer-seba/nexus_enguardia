#!/usr/bin/env bash
# Restauración. Se ejecuta EN SECO una vez al mes contra un servidor de prueba.
#
# Un respaldo no probado es una hipótesis. La única forma de saber que puedes
# recuperarte es recuperarte, con cronómetro, antes de necesitarlo.
set -euo pipefail

ARCHIVO="${1:?Uso: ./restaurar.sh enguardia_2026-08-10_0300.sql.gz.gpg}"
: "${BACKUP_GPG_PASSPHRASE:?Falta BACKUP_GPG_PASSPHRASE}"

echo "▸ Descifrando y restaurando $ARCHIVO"
gpg --batch --quiet --decrypt --passphrase "$BACKUP_GPG_PASSPHRASE" "$ARCHIVO" \
  | gunzip \
  | docker compose -f docker-compose.prod.yml exec -T postgres \
      psql -U eg_owner -d enguardia -v ON_ERROR_STOP=1

echo "▸ Reaplicando la capa propia (vistas, RLS, particiones)"
docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -U eg_owner -d enguardia -v ON_ERROR_STOP=1 < ../api/prisma/sql/01-plataforma.sql

echo "▸ Comprobación"
docker compose -f docker-compose.prod.yml exec -T postgres psql -U eg_owner -d enguardia -c \
  "SELECT (SELECT count(*) FROM trabajadores) AS trabajadores,
          (SELECT count(*) FROM documentos)   AS documentos,
          (SELECT count(*) FROM documento_versiones) AS versiones;"

echo "Restauración terminada. Anota cuánto tardó: ese es tu RTO real."
