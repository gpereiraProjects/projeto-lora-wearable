param([string]$SitlDirectory = "$env:USERPROFILE\Documents\Mission Planner\sitl")
$ErrorActionPreference = 'Stop'
$executable = Join-Path $SitlDirectory 'ArduCopter.exe'
if (-not (Test-Path -LiteralPath $executable)) { throw "SITL não encontrado: $executable" }
if (Get-NetTCPConnection -State Listen -LocalPort 5760 -ErrorAction SilentlyContinue) {
  throw 'Porta 5760 já ocupada. Usar a instância existente ou confirmar o seu endpoint.'
}
$stateDirectory = Join-Path ([IO.Path]::GetTempPath()) ('guardian-sitl-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stateDirectory | Out-Null
@('MAV1_POSITION 2', 'MAV1_EXT_STAT 2', 'MAV_GCS_SYSID 254', 'FS_GCS_ENABLE 1', 'FS_GCS_TIMEOUT 5', 'SIM_SPEEDUP 1') | Set-Content (Join-Path $stateDirectory 'telemetry.parm')
$process = Start-Process -FilePath $executable -ArgumentList @('-S', '--model', '+', '--speedup', '1', '--home=40,-8,100,0', '--defaults', ('"' + (Join-Path $stateDirectory 'telemetry.parm') + '"')) -WorkingDirectory $stateDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateDirectory 'stdout.log') -RedirectStandardError (Join-Path $stateDirectory 'stderr.log') -PassThru
Write-Host "SITL iniciado (PID $($process.Id)), sem comandos de armamento ou descolagem."
Write-Host 'Endpoint: tcp://127.0.0.1:5760. Aguardar cerca de 30 segundos pelo GPS.'
Write-Host "Logs: $stateDirectory"
Write-Host "Para terminar esta instância: Stop-Process -Id $($process.Id)"
