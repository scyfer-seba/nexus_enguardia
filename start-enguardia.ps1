# Arranque automatico de ENGUARDIA en este equipo. Idempotente: lanza SOLO los
# bucles (run-api.ps1 / run-web.ps1) que no esten corriendo, asi que sirve igual
# para el arranque al iniciar sesion (tarea "ENGUARDIA") y como vigilante cada
# 5 min (tarea "ENGUARDIA-vigilante", via silencioso.vbs: sin ventana visible).
# Levanta: contenedores (Postgres/Redis/MinIO) + API (:3000) + web (:8000).

$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\Sebastian\Downloads\enguardia'
$logs = Join-Path $repo 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

# PATH completo (nodo, docker, npm) — una tarea programada no hereda el PATH de la shell.
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')

function Log($m) { "$([DateTime]::Now.ToString('yyyy-MM-dd HH:mm:ss'))  $m" | Tee-Object -FilePath (Join-Path $logs 'arranque.log') -Append }

# Candado: el arranque al iniciar sesion puede tardar minutos esperando a Docker;
# si el vigilante corre en medio, sin esto ambos lanzarian los bucles (duplicados).
$candado = New-Object System.Threading.Mutex($false, 'Local\ENGUARDIA-arranque')
if (-not $candado.WaitOne(0)) { return }

try {
  function Corriendo($script) {
    [bool](Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
      Where-Object { $_.CommandLine -match [regex]::Escape($script) })
  }
  $faltan = @('run-api.ps1', 'run-web.ps1') | Where-Object { -not (Corriendo $_) }
  if (-not $faltan) { return }   # todo en orden: silencio, no ensuciar el log cada 5 min
  Log "Faltan: $($faltan -join ', '). Levantando..."

  # 1. Esperar a que el motor de Docker responda (Docker Desktop tarda tras el login).
  $dockerOk = $false
  for ($i = 0; $i -lt 90; $i++) {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $dockerOk = $true; break }
    Start-Sleep 5
  }
  if (-not $dockerOk) { Log 'Docker no respondio en 7-8 min. Abortando.'; return }

  # 2. Contenedores (idempotente).
  Set-Location $repo
  docker compose up -d *>> (Join-Path $logs 'arranque.log')

  # 3. Esperar a Postgres.
  for ($i = 0; $i -lt 40; $i++) {
    docker exec eg-postgres pg_isready -U eg_owner -d enguardia *> $null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep 3
  }

  # 4. Solo los bucles que faltan, en ventana oculta. La API corre COMPILADA
  #    (node --env-file=.env dist/src/main.js): `node` no carga `.env` solo.
  foreach ($s in $faltan) {
    Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$repo\$s"
  }
  Log "Lanzados: $($faltan -join ', '). Logs en .\logs\"
}
finally { $candado.ReleaseMutex() }
