# Start DefectTrack for Office / Campus LAN access on port 26134
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Push-Location $root
docker compose up -d
Pop-Location

Push-Location (Join-Path $root "frontend")
npm run build
Pop-Location

$ip = (Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and $_.IPAddress -notmatch '^169\.254\.' } |
  Select-Object -First 1 -ExpandProperty IPAddress)
if ($ip) {
  Write-Host "`nDefectTrack LAN URL: http://${ip}:26134" -ForegroundColor Green
}

Push-Location (Join-Path $root "backend")
uvicorn app.main:app --host 0.0.0.0 --port 26134
Pop-Location
