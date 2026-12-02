#!/bin/sh
# Respaldo diario: base cifrada + archivos, con copia fuera del servidor.
# Un respaldo que vive en el mismo servidor no es un respaldo: es el mismo incendio.
set -eu
apk add --no-cache postgresql16-client gnupg aws-cli >/dev/null

FECHA=$(date +%Y-%m-%d_%H%M)
DESTINO=/respaldos
ARCHIVO="$DESTINO/enguardia_$FECHA.sql.gz.gpg"
FUERA="--endpoint-url $BACKUP_S3_ENDPOINT"

echo "▸ Volcando la base"
PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h postgres -U eg_owner -d enguardia --no-owner --clean --if-exists \
  | gzip -9 \
  | gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase "$BACKUP_GPG_PASSPHRASE" -o "$ARCHIVO"

# Un volcado que no se puede descifrar no sirve de nada.
gpg --batch --quiet --decrypt --passphrase "$BACKUP_GPG_PASSPHRASE" "$ARCHIVO" \
  | gunzip | head -c 200 | grep -q "PostgreSQL database dump"
echo "▸ Base lista y verificada: $(du -h "$ARCHIVO" | cut -f1)"

echo "▸ Archivos: copia incremental del almacén"
AWS_ACCESS_KEY_ID="$S3_USER" AWS_SECRET_ACCESS_KEY="$S3_PASSWORD" \
  aws s3 sync "s3://$S3_BUCKET" "$DESTINO/archivos" --endpoint-url http://minio:9000 --only-show-errors

echo "▸ Copiando fuera del servidor"
export AWS_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$BACKUP_SECRET_KEY"
aws s3 cp "$ARCHIVO" "s3://$BACKUP_S3_BUCKET/postgres/" $FUERA --only-show-errors
aws s3 sync "$DESTINO/archivos" "s3://$BACKUP_S3_BUCKET/archivos/" $FUERA --only-show-errors

echo "▸ Se conservan 14 días de base en el servidor"
find "$DESTINO" -maxdepth 1 -name 'enguardia_*.gpg' -mtime +14 -delete
echo "Respaldo completo."
