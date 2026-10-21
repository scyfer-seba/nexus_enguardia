#!/bin/sh
# Respaldo diario cifrado, con copia fuera del servidor.
#
# Regla 3-2-1: tres copias, dos medios, una fuera. Un respaldo que vive en el
# mismo servidor no es un respaldo: es el mismo incendio.
set -eu

FECHA=$(date +%Y-%m-%d_%H%M)
DESTINO=/respaldos
ARCHIVO="$DESTINO/enguardia_$FECHA.sql.gz.gpg"

echo "▸ Volcando la base"
PGPASSWORD="$POSTGRES_PASSWORD" pg_dump \
  -h postgres -U eg_owner -d enguardia --no-owner --clean --if-exists \
  | gzip -9 \
  | gpg --batch --yes --symmetric --cipher-algo AES256 \
        --passphrase "$BACKUP_GPG_PASSPHRASE" -o "$ARCHIVO"

TAMANO=$(du -h "$ARCHIVO" | cut -f1)
echo "▸ Respaldo local listo: $ARCHIVO ($TAMANO)"

# Verificación mínima: un volcado que no se puede descifrar no sirve de nada.
gpg --batch --quiet --decrypt --passphrase "$BACKUP_GPG_PASSPHRASE" "$ARCHIVO" \
  | gunzip | head -c 200 | grep -q "PostgreSQL database dump" \
  && echo "▸ Verificado: el archivo se descifra y contiene un volcado válido"

echo "▸ Copiando fuera del servidor"
apk add --no-cache aws-cli >/dev/null 2>&1 || true
AWS_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$BACKUP_SECRET_KEY" \
  aws s3 cp "$ARCHIVO" "s3://$BACKUP_S3_BUCKET/postgres/" --endpoint-url "$BACKUP_S3_ENDPOINT"

echo "▸ Rotando: se conservan 14 días en local"
find "$DESTINO" -name 'enguardia_*.gpg' -mtime +14 -delete

echo "Respaldo completo."
