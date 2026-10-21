# Ejecuta la API en bucle: si se cae, vuelve a arrancar. Lo lanza start-enguardia.ps1.
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$repo = 'C:\Users\Sebastian\Downloads\enguardia'
$log = Join-Path $repo 'logs\api.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
Set-Location (Join-Path $repo 'api')

"$([DateTime]::Now)  compilando..." | Out-File $log -Append
& npm run build *>> $log

while ($true) {
  "$([DateTime]::Now)  arrancando API (node --env-file=.env dist/src/main.js)" | Out-File $log -Append
  & node --env-file=.env dist/src/main.js *>> $log
  "$([DateTime]::Now)  la API terminó (exit $LASTEXITCODE); reintento en 5s" | Out-File $log -Append
  Start-Sleep 5
}
