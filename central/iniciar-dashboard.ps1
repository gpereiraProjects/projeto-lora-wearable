param(
    [switch]$NoBrowser,
    [ValidateRange(0, 86400)]
    [int]$StopAfterSeconds = 0
)

$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$backendDir = Join-Path $projectRoot 'backend'
$frontendDir = Join-Path $projectRoot 'frontend'
$dashboardUrl = 'http://127.0.0.1:5173/'
$backendUrl = 'http://127.0.0.1:3001/api/health'
$backendProcess = $null
$frontendProcess = $null
$logId = [guid]::NewGuid().ToString('N')
$backendLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-backend-$logId.log"
$backendErrorLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-backend-$logId-error.log"
$frontendLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-frontend-$logId.log"
$frontendErrorLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-frontend-$logId-error.log"

function Wait-ForService {
    param(
        [string]$Name,
        [string]$Url,
        [System.Diagnostics.Process]$Process,
        [string]$ErrorLog
    )
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline) {
        $Process.Refresh()
        if ($Process.HasExited) {
            $details = if (Test-Path -LiteralPath $ErrorLog) { Get-Content -LiteralPath $ErrorLog -Raw } else { '' }
            throw "$Name terminou antes de iniciar. $details"
        }
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) { return }
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    throw "$Name não respondeu em 30 segundos. Consulta o registo: $ErrorLog"
}

function Ensure-Dependencies {
    param([string]$Directory, [string[]]$ExpectedPackages)
    $missing = @($ExpectedPackages | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Directory "node_modules\$_\package.json")) })
    if ($missing.Count -eq 0) { return }
    Write-Host "A instalar dependências em $Directory ..."
    Push-Location $Directory
    try {
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "Falhou a instalação de dependências em $Directory." }
    } finally {
        Pop-Location
    }
}

try {
    $nodeCommand = Get-Command node.exe -ErrorAction Stop
    Get-Command npm.cmd -ErrorAction Stop | Out-Null
    $versionText = (& $nodeCommand.Source --version).TrimStart('v')
    if ([version]$versionText -lt [version]'22.12.0') {
        throw 'É necessário Node.js 22.12 ou superior.'
    }

    Ensure-Dependencies -Directory $backendDir -ExpectedPackages @('express', 'mqtt')
    Ensure-Dependencies -Directory $frontendDir -ExpectedPackages @('vite')

    Write-Host 'A iniciar o backend em modo de demonstração...'
    $backendProcess = Start-Process -FilePath $nodeCommand.Source `
        -ArgumentList @('--env-file=.env.demo', 'src/index.js') `
        -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $backendLog -RedirectStandardError $backendErrorLog
    Wait-ForService -Name 'O backend' -Url $backendUrl -Process $backendProcess -ErrorLog $backendErrorLog

    Write-Host 'A iniciar o dashboard...'
    $frontendProcess = Start-Process -FilePath $nodeCommand.Source `
        -ArgumentList @('node_modules/vite/bin/vite.js', '--host', '127.0.0.1') `
        -WorkingDirectory $frontendDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $frontendLog -RedirectStandardError $frontendErrorLog
    Wait-ForService -Name 'O dashboard' -Url $dashboardUrl -Process $frontendProcess -ErrorLog $frontendErrorLog

    Write-Host "Dashboard disponível em $dashboardUrl"
    Write-Host 'Modo de demonstração: os dados em memória desaparecem ao parar o backend.'
    if (-not $NoBrowser) {
        try { Start-Process $dashboardUrl | Out-Null }
        catch { Write-Warning "Não foi possível abrir o navegador. Abre manualmente $dashboardUrl" }
    }
    Write-Host 'Mantém este terminal aberto. Usa Ctrl+C para parar o dashboard.'

    $startedAt = Get-Date
    while ($true) {
        Start-Sleep -Seconds 1
        $backendProcess.Refresh()
        $frontendProcess.Refresh()
        if ($backendProcess.HasExited -or $frontendProcess.HasExited) {
            throw 'O backend ou o dashboard terminou inesperadamente.'
        }
        if ($StopAfterSeconds -gt 0 -and ((Get-Date) - $startedAt).TotalSeconds -ge $StopAfterSeconds) { break }
    }
} catch {
    Write-Host "Erro: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Registos: $backendLog; $backendErrorLog; $frontendLog; $frontendErrorLog"
    exit 1
} finally {
    foreach ($child in @($frontendProcess, $backendProcess)) {
        if ($null -eq $child) { continue }
        $child.Refresh()
        if (-not $child.HasExited) {
            Stop-Process -Id $child.Id -ErrorAction SilentlyContinue
            $child.WaitForExit(5000) | Out-Null
        }
    }
    Write-Host 'Dashboard parado.'
}
