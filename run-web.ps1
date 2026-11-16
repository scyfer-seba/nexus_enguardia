# Ejecuta el frontend en bucle. Lo lanza start-enguardia.ps1.
#
# Sirve el build de producción (web/dist) con serve-prod.js en vez del
# servidor de desarrollo de Vite: nada de recompilar al vuelo por cada
# request, assets minificados y con cache-control, listo para tráfico real
# sostenido. Se recompila una vez al arrancar (igual que hace run-api.ps1
# con la API), así cada reinicio del stack sirve el código más reciente.
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$repo = 'C:\Users\Sebastian\Downloads\enguardia'
$log = Join-Path $repo 'logs\web.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
Set-Location (Join-Path $repo 'web')
$env:WEB_PORT = '8000'
$env:WEB_HOST = '0.0.0.0'   # abierto a la red de la oficina; poner '127.0.0.1' para dejarlo solo en este equipo
# HTTPS con el certificado propio del equipo (deploy/certs, fuera de git). Quitar estas dos líneas = volver a HTTP
# (y revertir S3_ENDPOINT_PUBLICO, WEB_ORIGIN y COOKIE_SECURE en api/.env).
$env:WEB_CERT = Join-Path $repo 'deploy\certs\enguardia.crt'
$env:WEB_KEY = Join-Path $repo 'deploy\certs\enguardia.key'

"$([DateTime]::Now)  compilando (npm run build)..." | Out-File $log -Append
& npm run build *>> $log

while ($true) {
  "$([DateTime]::Now)  arrancando web (node serve-prod.js)" | Out-File $log -Append
  & node serve-prod.js *>> $log
  "$([DateTime]::Now)  la web terminó (exit $LASTEXITCODE); reintento en 5s" | Out-File $log -Append
  Start-Sleep 5
}
