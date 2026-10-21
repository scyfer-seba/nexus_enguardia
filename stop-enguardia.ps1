# Detiene ENGUARDIA: API (:3000), web (:8000) y sus bucles de reinicio.
# Los contenedores NO se tocan (tienen restart: unless-stopped). Para pararlos:
#   docker compose stop      (o  docker compose down  para quitarlos)

$ErrorActionPreference = 'Continue'
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')

# 1. Matar PRIMERO los bucles de reinicio (run-api.ps1 / run-web.ps1); si no,
#    relanzan node a los 5 s. Antes el filtro buscaba 'enguardia\api' + 'npm run'
#    y no calzaba con ninguno: tras cada stop+start quedaban bucles duplicados.
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -match 'run-(api|web)\.ps1' } |
  ForEach-Object { Write-Host "bucle $($_.ProcessId)"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 2. Matar los node del repo (se lanzan con rutas relativas: se reconocen por el script).
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'dist[\\/]src[\\/]main\.js|serve-prod\.js' } |
  ForEach-Object { Write-Host "node $($_.ProcessId)"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 3. Por si queda algo suelto en los puertos.
foreach ($p in 3000, 8000) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    Select-Object -Expand OwningProcess -Unique |
    ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
}
Write-Host 'ENGUARDIA (API + web) detenida.'
