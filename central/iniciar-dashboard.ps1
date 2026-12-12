param(
    [switch]$Demo,
    [switch]$NoBrowser,
    [switch]$ValidateOnly,
    [ValidateRange(0, 86400)]
    [int]$StopAfterSeconds = 0
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$projectRoot = $PSScriptRoot
$backendDir = Join-Path $projectRoot 'backend'
$frontendDir = Join-Path $projectRoot 'frontend'
$composePath = Join-Path $backendDir 'compose.yaml'
$dashboardUrl = 'http://127.0.0.1:5173/'
$backendBase = 'http://127.0.0.1:3001'
$expectedStorage = if ($Demo) { 'memory' } else { 'postgres' }
$expectedPostgresMajor = 17
$backendProcess = $null
$frontendProcess = $null
$gpsProcess = $null
$useDrone = $true # O drone integra sempre o dashboard; configuração única em backend/.env
$droneConfiguration = $null
$gpsUrl = $null
$logId = [guid]::NewGuid().ToString('N')
$backendLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-backend-$logId.log"
$backendErrorLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-backend-$logId-error.log"
$frontendLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-frontend-$logId.log"
$frontendErrorLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-frontend-$logId-error.log"
$gpsLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-gps-$logId.log"
$gpsErrorLog = Join-Path ([System.IO.Path]::GetTempPath()) "lora-guardian-gps-$logId-error.log"
$savedEnvironment = @{}
foreach ($name in @('Path', 'STORAGE', 'GUARDIAN_DOCKER_DATABASE', 'PORT', 'HOST', 'API_PROXY_TARGET', 'DOTENV_CONFIG_OVERRIDE', 'DOTENV_CONFIG_PATH')) {
    $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

function Confirm-Action([string]$Message) {
    while ($true) {
        $answer = ([string](Read-Host "$Message [Y/N]")).Trim().ToUpperInvariant()
        if ($answer -eq 'Y') { return $true }
        if ($answer -in @('N', '')) { return $false }
        Write-Host 'Responde Y ou N.'
    }
}

function Refresh-ExecutablePath {
    $entries = @(
        [Environment]::GetEnvironmentVariable('Path', 'Machine')
        [Environment]::GetEnvironmentVariable('Path', 'User')
        $env:Path
    ) -split ';'
    $env:Path = ($entries | Where-Object { $_ } | Select-Object -Unique) -join ';'
}

function Install-WithWinget([string]$Name, [string]$PackageId) {
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if (!$winget) { throw "Para instalar $Name, instala o App Installer da Microsoft e volta a executar o script." }

    & $winget.Source install --id $PackageId --exact --source winget --interactive | Out-Host
    $result = $LASTEXITCODE
    if ($result -in @(1641, 3010, -1978334967, -1978334966)) {
        throw 'A instalação requer um reinício do Windows. Depois, executa novamente .\central\iniciar-dashboard.ps1.'
    }
    if ($result -ne 0) { throw "O WinGet não conseguiu preparar $Name (código $result)." }
    Refresh-ExecutablePath
}

function Find-DockerDesktop {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\Docker Desktop.exe')
        (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe')
    )
    $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}

function Find-Docker {
    $command = Get-Command docker.exe -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    $desktop = Find-DockerDesktop
    if ($desktop) {
        $binary = Join-Path (Split-Path -Parent $desktop) 'resources\bin\docker.exe'
        if (Test-Path -LiteralPath $binary -PathType Leaf) { return $binary }
    }
}

function Get-DockerExecutable {
    $dockerPath = Find-Docker
    if (!$dockerPath) {
        if (!(Confirm-Action 'Docker Desktop em falta. Queres instalá-lo?')) {
            throw 'Docker Desktop não encontrado. Arranque cancelado.'
        }
        Install-WithWinget 'Docker Desktop' 'Docker.DockerDesktop'
        $dockerPath = Find-Docker
        if (!$dockerPath) { throw 'O Docker Desktop ainda não ficou disponível. Abre um novo terminal e volta a executar o script.' }
    }
    & $dockerPath compose version 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        if (!(Confirm-Action 'Docker Compose indisponível. Queres atualizar o Docker Desktop?')) {
            throw 'Docker Compose não encontrado. Arranque cancelado.'
        }
        Install-WithWinget 'Docker Desktop' 'Docker.DockerDesktop'
        $dockerPath = Find-Docker
        if (!$dockerPath) { throw 'Docker Desktop indisponível após a atualização.' }
        & $dockerPath compose version 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Docker Compose indisponível após a atualização.' }
    }
    return $dockerPath
}

function Wait-ForDocker([string]$Executable) {
    $endpoint = $env:DOCKER_HOST
    if ($env:DOCKER_CONTEXT -or !$endpoint) {
        $endpoint = & $Executable context inspect --format '{{.Endpoints.docker.Host}}' 2>$null
        if ($LASTEXITCODE -ne 0) { throw 'Não foi possível identificar o contexto do Docker.' }
    }
    if ($endpoint -notmatch '^(npipe:////\./pipe/|unix:///)' -and $endpoint -notmatch '^tcp://(127\.0\.0\.1|localhost|\[::1\])[:/]') {
        throw 'O contexto do Docker aponta para um servidor remoto. Seleciona o contexto local do Docker Desktop.'
    }
    $engineType = & $Executable info --format '{{.OSType}}' 2>$null
    if ($LASTEXITCODE -ne 0) {
        $desktop = Find-DockerDesktop
        if (!$desktop) { throw 'O motor do Docker não está acessível. Abre o Docker Desktop e volta a executar o script.' }
        Write-Host 'A iniciar o Docker Desktop. Conclui a configuração inicial se o Docker a apresentar.'
        Start-Process -FilePath $desktop -WindowStyle Hidden
        $deadline = (Get-Date).AddSeconds(90)
        do {
            Start-Sleep -Seconds 2
            $engineType = & $Executable info --format '{{.OSType}}' 2>$null
        } while ($LASTEXITCODE -ne 0 -and (Get-Date) -lt $deadline)
        if ($LASTEXITCODE -ne 0) { throw 'O motor do Docker não ficou acessível. Verifica o estado do Docker Desktop e as permissões da sessão.' }
    }
    if ($engineType -ne 'linux') { throw 'Seleciona o modo de contentores Linux no Docker Desktop para iniciar o PostgreSQL.' }
}

function Find-CompatibleNode {
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    if (!$node -or !(Get-Command npm.cmd -ErrorAction SilentlyContinue)) { return }
    $version = & $node.Source --version 2>$null
    if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+\.\d+\.\d+)$' -and [version]$Matches[1] -ge [version]'22.12.0') {
        return $node.Source
    }
}

function Get-NodeExecutable {
    $binary = Find-CompatibleNode
    if ($binary) { return $binary }
    if (!(Confirm-Action 'É necessário Node.js 22.12 ou superior com npm. Queres instalar ou atualizar o Node.js LTS?')) {
        throw 'Node.js compatível ou npm em falta. Arranque cancelado.'
    }
    Install-WithWinget 'Node.js LTS' 'OpenJS.NodeJS.LTS'
    $binary = Find-CompatibleNode
    if (!$binary) { throw 'O Node.js ou o npm ainda não estão disponíveis. Abre um novo terminal e volta a executar o script.' }
    return $binary
}

function Assert-PortAvailable([int]$Port, [Net.IPAddress]$Address = [Net.IPAddress]::Loopback) {
    $listener = [Net.Sockets.TcpListener]::new($Address, $Port)
    try {
        $listener.ExclusiveAddressUse = $true
        $listener.Start()
    } catch {
        throw "A porta $Port está ocupada ou indisponível. Verifica se já tens o dashboard a correr."
    } finally {
        $listener.Stop()
    }
}

function Get-DroneConfiguration {
    Push-Location $backendDir
    try {
        $output = & $nodeExecutable 'scripts/launcher-drone.js'
        $result = $output | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or $result.error) { throw $result.error }
        return $result
    } finally { Pop-Location }
}

function Use-BackendEnvironment {
    # Node --env-file must win over inherited shell values. Values stay in the
    # private file; only missing flight safeguards receive a safe default here.
    foreach ($name in @($droneConfiguration.environmentKeys) + @('DOTENV_CONFIG_OVERRIDE', 'DOTENV_CONFIG_PATH', 'TELLO_LOCAL_PORT', 'TELLO_KEEPALIVE_COMMAND', 'TELLO_MOVE_STEP_CM', 'TELLO_ENABLED', 'TELLO_VIDEO_ENABLED', 'DRONE_ENABLED', 'TELLO_FLIGHT_ENABLED', 'DRONE_EXECUTION_ENABLED')) {
        if (!$savedEnvironment.ContainsKey($name)) {
            $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        }
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    # Missing safety flags always fail closed, even when inherited from a shell.
    if ($droneConfiguration.environmentKeys -notcontains 'TELLO_FLIGHT_ENABLED') { $env:TELLO_FLIGHT_ENABLED = 'false' }
    if ($droneConfiguration.environmentKeys -notcontains 'DRONE_EXECUTION_ENABLED') { $env:DRONE_EXECUTION_ENABLED = 'false' }
}

function Start-NpmService {
    param([string]$Script, [string]$OutputLog, [string]$ErrorLog)
    $npmCommand = Get-Command npm.cmd -ErrorAction Stop
    $npmCli = Join-Path (Split-Path -Parent $npmCommand.Source) 'node_modules\npm\bin\npm-cli.js'
    if (!(Test-Path -LiteralPath $npmCli -PathType Leaf)) { throw 'Não foi possível localizar o npm-cli.js junto do npm.cmd.' }
    # Equivalent to npm run <script>, with a concrete root PID for tree cleanup.
    return Start-Process -FilePath $nodeExecutable -ArgumentList @(('"' + $npmCli + '"'), 'run', $Script) `
        -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $OutputLog -RedirectStandardError $ErrorLog
}

function Wait-ForGpsListener {
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-Date) -lt $deadline) {
        $gpsProcess.Refresh()
        if ($gpsProcess.HasExited) { throw "O proxy GPS terminou antes de iniciar. Consulta $gpsErrorLog" }
        $client = [Net.Sockets.TcpClient]::new()
        try {
            $connection = $client.BeginConnect($droneConfiguration.host, $droneConfiguration.port, $null, $null)
            if ($connection.AsyncWaitHandle.WaitOne(500)) {
                $client.EndConnect($connection)
                return
            }
        } catch { } finally { $client.Dispose() }
        Start-Sleep -Milliseconds 250
    }
    throw "A porta HTTPS GPS não ficou à escuta. Consulta $gpsErrorLog"
}

function Stop-OwnedProcessTree($Process) {
    if ($null -eq $Process) { return }
    # Capture descendants even if npm already exited: its server can still be
    # alive with the original parent PID. Never kill processes by port/name.
    $Process.Refresh()
    try {
        $all = @(Get-CimInstance Win32_Process -ErrorAction Stop)
        $parents = @([int]$Process.Id)
        $seen = @{}
        $children = @()
        while ($parents.Count) {
            $next = @()
            foreach ($item in $all) {
                if ($parents -contains [int]$item.ParentProcessId -and !$seen.ContainsKey([int]$item.ProcessId)) {
                    if ($item.ProcessId -eq $PID) { continue }
                    if ($item.ParentProcessId -eq $Process.Id -and $Process.HasExited -and $item.CreationDate -gt $Process.ExitTime) { continue }
                    $seen[[int]$item.ProcessId] = $true
                    $children += $item; $next += [int]$item.ProcessId
                }
            }
            $parents = $next
        }
        [array]::Reverse($children)
        foreach ($item in $children) {
            $child = Get-Process -Id $item.ProcessId -ErrorAction SilentlyContinue
            if ($child -and [math]::Abs(($child.StartTime.ToUniversalTime() - $item.CreationDate.ToUniversalTime()).TotalSeconds) -lt 1) {
                Stop-Process -InputObject $child -ErrorAction SilentlyContinue
                $child.WaitForExit(5000) | Out-Null
            }
        }
    } catch {
        # Windows fallback still targets only this launcher's process tree.
        if (!$Process.HasExited) { & taskkill.exe /PID $Process.Id /T /F 2>$null | Out-Null }
    }
    $Process.Refresh()
    if (!$Process.HasExited) { Stop-Process -InputObject $Process -ErrorAction SilentlyContinue; $Process.WaitForExit(5000) | Out-Null }
}

function Wait-ForService {
    param(
        [string]$Name,
        [string]$Url,
        [System.Diagnostics.Process]$Process,
        [string]$ErrorLog,
        [switch]$Api
    )
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline) {
        $Process.Refresh()
        if ($Process.HasExited) {
            throw "$Name terminou antes de iniciar. Consulta o registo em $ErrorLog"
        }
        try {
            if ($Api) {
                $response = Invoke-RestMethod -Uri $Url -UseBasicParsing -TimeoutSec 2
                if ($response.status -eq 'ok' -and $response.storage -eq $expectedStorage) { return }
            } else {
                $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
                if ($response.StatusCode -eq 200) { return }
            }
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    throw "$Name não respondeu em 30 segundos. Consulta o registo: $ErrorLog"
}

function Ensure-Dependencies {
    param([string]$Directory)
    $package = Get-Content -LiteralPath (Join-Path $Directory 'package.json') -Raw | ConvertFrom-Json
    $lockFile = Get-Item -LiteralPath (Join-Path $Directory 'package-lock.json')
    $installedLock = Get-Item -LiteralPath (Join-Path $Directory 'node_modules\.package-lock.json') -ErrorAction SilentlyContinue
    $expected = @($package.dependencies.PSObject.Properties.Name) + @($package.devDependencies.PSObject.Properties.Name)
    $missing = @($expected | Where-Object { $_ -and !(Test-Path -LiteralPath (Join-Path $Directory "node_modules\$_\package.json")) })
    if ($missing.Count -eq 0 -and $installedLock -and $installedLock.LastWriteTimeUtc -ge $lockFile.LastWriteTimeUtc) { return }
    Write-Host "A instalar dependências em $Directory ..."
    Push-Location $Directory
    try {
        & npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "Falhou a instalação de dependências em $Directory." }
    } finally {
        Pop-Location
    }
}

function Invoke-DatabaseProbe([string]$Command) {
    Push-Location $backendDir
    try {
        $arguments = @('scripts/launcher-db.js', $Command)
        if ($useDrone) { $arguments = @('--env-file=.env') + $arguments }
        $output = & $nodeExecutable @arguments
        if ($LASTEXITCODE -ne 0) { throw 'Falhou a verificação da configuração do PostgreSQL.' }
        return $output | ConvertFrom-Json
    } finally {
        Pop-Location
    }
}

function Start-Postgres([string]$Executable) {
    $compose = @('compose', '--file', $composePath)
    $containers = @(& $Executable @compose ps --all --quiet postgres)
    if ($LASTEXITCODE -ne 0) { throw 'Falhou a consulta do contentor PostgreSQL no Docker.' }

    if (!$containers.Count) {
        if (!(Confirm-Action "PostgreSQL $expectedPostgresMajor do projeto em falta. Queres criar o contentor?")) {
            throw 'PostgreSQL não encontrado. Arranque cancelado.'
        }
        & $Executable @compose up --detach --no-recreate postgres | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Falhou a criação do contentor PostgreSQL. Verifica a saída do Docker.' }
    } else {
        $running = & $Executable @compose ps --status running --quiet postgres
        if ($LASTEXITCODE -ne 0) { throw 'Falhou a consulta do estado do PostgreSQL.' }
        if (!$running) {
            & $Executable @compose start postgres | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'O contentor PostgreSQL existente não arrancou. Verifica os registos no Docker Desktop.' }
        }
    }
    $address = & $Executable @compose port postgres 5432
    if ($LASTEXITCODE -ne 0 -or $address -ne '127.0.0.1:55432') {
        throw 'O Docker não publicou o PostgreSQL em 127.0.0.1:55432. Verifica o contentor do projeto no Docker Desktop.'
    }
}

function Wait-ForPostgres {
    $deadline = (Get-Date).AddSeconds(60)
    do {
        $result = Invoke-DatabaseProbe 'version'
        if ($result.version) { break }
        if ($result.error -in @('28P01', '28000', '3D000')) {
            throw "O PostgreSQL respondeu, mas recusou as credenciais ou a base guardian (código $($result.error)). Verifica o DATABASE_URL."
        }
        Start-Sleep -Milliseconds 750
    } while ((Get-Date) -lt $deadline)
    if (!$result.version) { throw "O PostgreSQL não ficou acessível na porta 55432. Verifica o contentor e a ligação no Docker Desktop (código $($result.error))." }
    $major = [int][math]::Floor($result.version / 10000)
    if ($major -ne $expectedPostgresMajor) {
        if (!(Confirm-Action "O PostgreSQL existente é $major. O projeto usa $expectedPostgresMajor. Queres ver como preparar a mudança?")) {
            throw 'A versão instalada do PostgreSQL é incompatível. Arranque cancelado.'
        }
        throw "Faz uma cópia de segurança da base e migra os dados da versão $major para um ambiente PostgreSQL $expectedPostgresMajor antes de retomar o arranque. Consulta a secção Arranque com o Docker em central/README.md."
    }
}

function Offer-OperatorAccount {
    $result = Invoke-DatabaseProbe 'operator'
    if ($result.error) { throw "Falhou a verificação das contas de operador (código $($result.error))." }
    if ($result.operator) { return }
    if (!(Confirm-Action 'Ainda não existe uma conta de operador. Queres criá-la agora?')) {
        Write-Host 'O dashboard vai abrir. Cria uma conta de operador antes de iniciares sessão.'
        return
    }
    $email = Read-Host 'Email do operador'
    $displayName = Read-Host 'Nome do operador'
    Push-Location $backendDir
    try {
        $arguments = @('scripts/create-user.js', 'operator', $email, $displayName)
        if ($useDrone) { $arguments = @('--env-file=.env') + $arguments }
        & $nodeExecutable @arguments
        if ($LASTEXITCODE -ne 0) { throw 'Falhou a criação da conta de operador.' }
    } finally {
        Pop-Location
    }
}

try {
    if ($ValidateOnly) {
        $nodeExecutable = Find-CompatibleNode
        if (!$nodeExecutable) { throw 'Validação requer Node.js 22.12+ e npm já instalados.' }
        if ($useDrone) {
            $droneConfiguration = Get-DroneConfiguration
            foreach ($warning in $droneConfiguration.warnings) { Write-Warning $warning }
            Write-Host 'Backend planeado: node --env-file=.env src/index.js.'
            if ($droneConfiguration.proxyReady) { Write-Host "Proxy planeado: npm run start:tt:https em $($droneConfiguration.host):$($droneConfiguration.port)." }
            else { Write-Warning 'Proxy GPS omitido; o restante dashboard pode arrancar.' }
        } else { Write-Host 'Integração drone não selecionada; arranque habitual do dashboard.' }
        Write-Host 'Validação concluída sem iniciar serviços, instalar dependências ou contactar hardware.'
        return
    }
    Assert-PortAvailable 3001
    Assert-PortAvailable 5173
    $nodeExecutable = Get-NodeExecutable
    Ensure-Dependencies -Directory $backendDir
    $droneConfiguration = Get-DroneConfiguration
    Use-BackendEnvironment
    $expectedStorage = if ($Demo) { 'memory' } else { $droneConfiguration.storage }
    $env:STORAGE = $expectedStorage
    $env:PORT = '3001'
    $env:HOST = '127.0.0.1'
    $env:API_PROXY_TARGET = $backendBase
    $env:GUARDIAN_DOCKER_DATABASE = '0'
    foreach ($warning in $droneConfiguration.warnings) { Write-Warning $warning }
    $backendArguments = @('--env-file=.env', 'src/index.js')
    if ($expectedStorage -eq 'memory') {
        Write-Host 'A iniciar o backend em memória (override -Demo quando indicado)...'
    } else {
        $dockerExecutable = Get-DockerExecutable
        Wait-ForDocker $dockerExecutable
        $configuration = Invoke-DatabaseProbe 'configuration'
        if (!$configuration.docker) {
            if (!(Confirm-Action 'A configuração aponta para outra base. Queres usar a base guardian do Docker nesta execução?')) {
                throw 'Mudança para a base do Docker recusada. Arranque cancelado.'
            }
            $env:GUARDIAN_DOCKER_DATABASE = '1'
        }
        Write-Host 'A preparar o PostgreSQL no Docker...'
        Start-Postgres $dockerExecutable
        Wait-ForPostgres
        Write-Host 'A iniciar o backend com PostgreSQL...'
    }

    Write-Host 'A iniciar o backend com backend/.env...'
    $backendProcess = Start-Process -FilePath $nodeExecutable -ArgumentList $backendArguments `
        -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $backendLog -RedirectStandardError $backendErrorLog
    Wait-ForService -Name 'O backend' -Url "$backendBase/api/health" -Process $backendProcess -ErrorLog $backendErrorLog -Api
    if ($expectedStorage -eq 'postgres') { Offer-OperatorAccount }

    if ($useDrone -and $droneConfiguration.proxyReady) {
        try {
            Assert-PortAvailable -Port $droneConfiguration.port -Address ([Net.IPAddress]::Parse($droneConfiguration.host))
            Write-Host 'A iniciar o proxy GPS com npm run start:tt:https...'
            $gpsProcess = Start-NpmService -Script 'start:tt:https' -OutputLog $gpsLog -ErrorLog $gpsErrorLog
            Wait-ForGpsListener
            $gpsUrl = "https://$($droneConfiguration.host):$($droneConfiguration.port)/api/ingest/drones/drone-tt-01/gps"
        } catch {
            Write-Warning "GPS HTTPS indisponível: $($_.Exception.Message). O dashboard continua a arrancar."
            Stop-OwnedProcessTree $gpsProcess; $gpsProcess = $null
        }
    } elseif ($useDrone) { Write-Warning 'GPS HTTPS não iniciado. Corrige os avisos acima e reinicia o lançador; o dashboard continua disponível.' }

    Ensure-Dependencies -Directory $frontendDir
    $env:API_PROXY_TARGET = $backendBase
    Write-Host 'A iniciar o dashboard...'
    $frontendProcess = Start-Process -FilePath $nodeExecutable `
        -ArgumentList @('node_modules/vite/bin/vite.js', '--host', '127.0.0.1') `
        -WorkingDirectory $frontendDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $frontendLog -RedirectStandardError $frontendErrorLog
    Wait-ForService -Name 'O dashboard' -Url $dashboardUrl -Process $frontendProcess -ErrorLog $frontendErrorLog
    Wait-ForService -Name 'O proxy do dashboard' -Url "${dashboardUrl}api/health" -Process $frontendProcess -ErrorLog $frontendErrorLog -Api

    Write-Host "Dashboard disponível em $dashboardUrl"
    Write-Host "Backend disponível em $backendBase"
    if ($gpsUrl) { Write-Host "GPS HTTPS disponível em $gpsUrl" }
    elseif ($useDrone) { Write-Host 'GPS HTTPS: inativo nesta execução.' }
    if ($Demo) { Write-Host 'Modo de demonstração. Os dados em memória desaparecem ao parar o backend.' }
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
        if ($gpsProcess) {
            $gpsProcess.Refresh()
            if ($gpsProcess.HasExited) {
                Write-Warning "O proxy GPS terminou. Consulta $gpsErrorLog; backend/dashboard continuam ativos."
                Stop-OwnedProcessTree $gpsProcess; $gpsProcess = $null; $gpsUrl = $null
            }
        }
        if ($StopAfterSeconds -gt 0 -and ((Get-Date) - $startedAt).TotalSeconds -ge $StopAfterSeconds) { break }
    }
} catch {
    Write-Host "Erro: $($_.Exception.Message)" -ForegroundColor Red
    @($backendLog, $backendErrorLog, $frontendLog, $frontendErrorLog, $gpsLog, $gpsErrorLog) | Where-Object { Test-Path -LiteralPath $_ } |
        ForEach-Object { Write-Host "Registo disponível em $_" }
    exit 1
} finally {
    foreach ($child in @($frontendProcess, $gpsProcess, $backendProcess)) { Stop-OwnedProcessTree $child }
    foreach ($name in $savedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process')
    }
    if ($frontendProcess -or $backendProcess) { Write-Host 'Dashboard parado.' }
}
