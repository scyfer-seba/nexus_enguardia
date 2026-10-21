#!/usr/bin/env bash
#
# Respaldo de la instalación de oficina: base de datos + archivos.
#
# Lo pensado es ejecutarlo por cron todas las noches (ver GUIA-OFICINA.md §6).
# Deja las copias en ~/respaldos-enguardia y conserva las últimas 14.
#
# AVISO IMPORTANTE: esto NO es un respaldo mientras viva en el mismo disco que
# los datos. Es la mitad del trabajo. La otra mitad —sacar la copia del
# equipo— es la que salva la empresa cuando el disco muere, y este script no
# puede hacerla por ti porque depende de dónde quieras guardarla.

set -euo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESTINO="${DESTINO_RESPALDO:-$HOME/respaldos-enguardia}"
FECHA="$(date +%Y-%m-%d_%H%M)"
CONSERVAR=14

if [[ -f "$AQUI/.env.oficina" ]]; then
  # shellcheck disable=SC1091
  set -a; source "$AQUI/.env.oficina"; set +a
else
  echo "No encuentro .env.oficina en $AQUI" >&2
  exit 1
fi

mkdir -p "$DESTINO"

echo "[$(date '+%F %T')] Respaldando…"

# ── Base de datos ───────────────────────────────────────────────────────────
# Formato custom (-Fc) y no SQL plano: se restaura con pg_restore, permite
# recuperar tablas sueltas y ocupa bastante menos.
docker exec eg-postgres pg_dump -U eg_owner -d enguardia -Fc \
  > "$DESTINO/base-$FECHA.dump"

# ── Archivos ────────────────────────────────────────────────────────────────
# Se copia el volumen entero de MinIO. Con pocos miles de documentos esto es
# rápido; si algún día pesa demasiado, conviene pasar a copias incrementales
# con `mc mirror`.
docker run --rm \
  -v enguardia-oficina_eg-minio:/datos:ro \
  -v "$DESTINO":/salida \
  alpine tar czf "/salida/archivos-$FECHA.tar.gz" -C /datos .

# ── Poda ────────────────────────────────────────────────────────────────────
# `ls -t` ordena por fecha; se borran las copias más antiguas del tope.
cd "$DESTINO"
ls -t base-*.dump      2>/dev/null | tail -n +$((CONSERVAR + 1)) | xargs -r rm --
ls -t archivos-*.tar.gz 2>/dev/null | tail -n +$((CONSERVAR + 1)) | xargs -r rm --

BASE_MB=$(du -m "base-$FECHA.dump" | cut -f1)
ARCH_MB=$(du -m "archivos-$FECHA.tar.gz" | cut -f1)
echo "[$(date '+%F %T')] Listo: base ${BASE_MB} MB, archivos ${ARCH_MB} MB en $DESTINO"

# Recordatorio deliberado en cada ejecución: si nadie lee el registro, al
# menos queda escrito el día que haga falta explicar qué pasó.
echo "    Recuerda que esta copia sigue en el mismo equipo. Sácala de aquí."
