param([string]$SitlDirectory = "$env:USERPROFILE\Documents\Mission Planner\sitl")
$ErrorActionPreference = 'Stop'
$backend = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path ([IO.Path]::GetTempPath()) ('guardian-sitl-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stateDirectory | Out-Null
@('MAV1_POSITION 2', 'MAV1_EXT_STAT 2') | Set-Content (Join-Path $stateDirectory 'telemetry.parm')
$previousEndpoint = $env:DRONE_ENDPOINT
$previousDuration = $env:DRONE_PROBE_MS
$process = $null
try {
  if (Get-NetTCPConnection -State Listen -LocalPort 5760 -ErrorAction SilentlyContinue) { throw 'Porta 5760 ocupada; usar o probe-drone.js com o endpoint existente.' }
  $process = Start-Process -FilePath (Join-Path $SitlDirectory 'ArduCopter.exe') -ArgumentList @('-S', '--model', '+', '--speedup', '1', '--home=40,-8,100,0', '--defaults', ('"' + (Join-Path $stateDirectory 'telemetry.parm') + '"')) -WorkingDirectory $stateDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateDirectory 'stdout.log') -RedirectStandardError (Join-Path $stateDirectory 'stderr.log') -PassThru
  $env:DRONE_ENDPOINT = 'tcp://127.0.0.1:5760'
  $env:DRONE_PROBE_MS = '30000'
  & node (Join-Path $PSScriptRoot 'probe-drone.js')
  $probeResult = $LASTEXITCODE
  Write-Host "Logs SITL: $stateDirectory"
  if ($probeResult -ne 0) { throw 'Falha na leitura de heartbeat/posição; consultar os logs.' }
} finally {
  if ($process -and -not $process.HasExited) { Stop-Process -Id $process.Id }
  $env:DRONE_ENDPOINT = $previousEndpoint
  $env:DRONE_PROBE_MS = $previousDuration
}
