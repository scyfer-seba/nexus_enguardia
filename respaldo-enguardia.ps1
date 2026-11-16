# Respaldo diario de ENGUARDIA: base de datos + archivos (liquidaciones, SGI,
# plantillas, documentos). Lo corre la tarea "ENGUARDIA-respaldo" via
# silencioso.vbs (sin ventana). Tambien se puede correr a mano.
#
# Deja en $destino una carpeta por dia:
#   2026-09-25\enguardia.dump   -> restaurar con pg_restore (ver CLAUDE.md)
#   2026-09-25\archivos\...     -> copia legible (los PDF se abren directo)
# y borra las de mas de $dias dias.
#
# ponytail: mismo disco que la app. Protege de borrados/errores, NO de que el
# disco muera. Para eso, copiar esta carpeta a un disco externo o nube (decision
# del usuario: son datos personales y de remuneraciones).

$ErrorActionPreference = 'Stop'
$destino = Join-Path $env:USERPROFILE 'ENGUARDIA-respaldos'
$dias = 14
$repo = 'C:\Users\Sebastian\Downloads\enguardia'
$log = Join-Path $repo 'logs\respaldo.log'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
function Log($m) { "$([DateTime]::Now.ToString('yyyy-MM-dd HH:mm:ss'))  $m" | Out-File $log -Append -Encoding utf8 }

$hoy = Join-Path $destino (Get-Date -Format 'yyyy-MM-dd')
try {
  New-Item -ItemType Directory -Force -Path $hoy | Out-Null

  # 1. Base de datos (formato custom: comprimido y restaurable por tabla).
  docker exec eg-postgres pg_dump -U eg_owner -d enguardia -Fc -f /tmp/respaldo.dump
  if ($LASTEXITCODE) { throw 'pg_dump fallo' }
  docker cp eg-postgres:/tmp/respaldo.dump "$hoy\enguardia.dump"
  if ($LASTEXITCODE) { throw 'docker cp (dump) fallo' }
  docker exec eg-postgres rm -f /tmp/respaldo.dump

  # 2. Archivos del bucket, como archivos normales (no el formato interno de MinIO).
  docker exec eg-minio sh -c 'rm -rf /tmp/respaldo && mc alias set yo http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc mirror --quiet --exclude "envios/*" yo/enguardia-documentos /tmp/respaldo >/dev/null'
  if ($LASTEXITCODE) { throw 'mc mirror fallo' }
  if (Test-Path "$hoy\archivos") { Remove-Item "$hoy\archivos" -Recurse -Force }
  docker cp eg-minio:/tmp/respaldo "$hoy\archivos"
  if ($LASTEXITCODE) { throw 'docker cp (archivos) fallo' }
  docker exec eg-minio rm -rf /tmp/respaldo

  # 2b. Copia CIFRADA fuera del equipo (opcional). Se activa con dos variables de entorno de usuario:
  #     ENGUARDIA_RESPALDO_EXTERNO = carpeta destino (disco externo o carpeta sincronizada con la nube)
  #     ENGUARDIA_RESPALDO_CLAVE   = ruta a un archivo con la clave (guardarla TAMBIEN fuera del equipo)
  #     Restaurar: openssl enc -d -aes-256-cbc -pbkdf2 -in X.dump.enc -out X.dump -pass file:<clave>
  $ext = [Environment]::GetEnvironmentVariable('ENGUARDIA_RESPALDO_EXTERNO', 'User')
  $clave = [Environment]::GetEnvironmentVariable('ENGUARDIA_RESPALDO_CLAVE', 'User')
  if ($ext -and $clave -and (Test-Path $ext) -and (Test-Path $clave)) {
    $openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
    $salida = Join-Path $ext "enguardia-$(Get-Date -Format 'yyyy-MM-dd').dump.enc"
    & $openssl enc -aes-256-cbc -pbkdf2 -salt -in "$hoy\enguardia.dump" -out $salida -pass "file:$clave"
    if ($LASTEXITCODE) { throw 'cifrado del respaldo externo fallo' }
    Get-ChildItem $ext -Filter 'enguardia-*.dump.enc' | Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-60) } | Remove-Item -Force
    Log "Copia cifrada externa: $salida"
  }

  # 3. Retencion.
  Get-ChildItem $destino -Directory |
    Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}$' -and $_.CreationTime -lt (Get-Date).AddDays(-$dias) } |
    Remove-Item -Recurse -Force

  $mb = [Math]::Round(((Get-ChildItem $hoy -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
  Log "OK $hoy ($mb MB)"
}
catch { Log "ERROR: $($_.Exception.Message)"; exit 1 }
