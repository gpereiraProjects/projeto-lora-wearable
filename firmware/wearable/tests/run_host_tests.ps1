param([string]$Compiler = "g++")
$ErrorActionPreference = "Stop"
$firmwareDir = Split-Path $PSScriptRoot -Parent
$hostBuild = Join-Path ([System.IO.Path]::GetTempPath()) ("guardian-tests-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $hostBuild | Out-Null
$compilerPath = (Get-Command $Compiler -ErrorAction Stop).Source
$env:PATH = (Split-Path $compilerPath -Parent) + [System.IO.Path]::PathSeparator + $env:PATH
$common = @("-std=c++17", "-Wall", "-Wextra", "-Werror", "-I$(Join-Path $PSScriptRoot 'host')")
$gpsSource = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Arduino/libraries/TinyGPSPlus/src'
if (!(Test-Path (Join-Path $gpsSource 'TinyGPS++.cpp'))) { throw 'Instalar TinyGPSPlus no Arduino antes dos testes GPS' }
$suites = @(
  @{ Name = "test_integrity"; Sources = @("tests/test_integrity.cpp", "src/cpp/payload.cpp", "src/cpp/buzzer.cpp") },
  @{ Name = "test_sensors"; Sources = @("tests/test_sensors.cpp", "src/cpp/ecg.cpp", "src/cpp/accelerometer.cpp") },
  @{ Name = "test_radio"; Sources = @("tests/test_radio.cpp", "src/cpp/payload.cpp") },
  @{ Name = "test_radio_production"; Sources = @("tests/test_radio.cpp", "src/cpp/payload.cpp"); Extra = @("-DGUARDIAN_DEMONSTRACAO=0") },
  @{ Name = "test_display"; Sources = @("tests/test_display.cpp") },
  @{ Name = "test_gps"; Sources = @("tests/test_gps.cpp"); Extra = @("-Wno-implicit-fallthrough", "-DARDUINO=10819", "-I$gpsSource", (Join-Path $gpsSource 'TinyGPS++.cpp')) },
  @{ Name = "test_profile_demo"; Sources = @("tests/test_network_policy.cpp"); Extra = @("-DGUARDIAN_DEMONSTRACAO=1") },
  @{ Name = "test_profile_production"; Sources = @("tests/test_network_policy.cpp"); Extra = @("-DGUARDIAN_DEMONSTRACAO=0") }
)
foreach ($suite in $suites) {
  $binary = Join-Path $hostBuild ($suite.Name + ".exe")
  $sources = @($suite.Sources | ForEach-Object { Join-Path $firmwareDir $_ })
  $extra = $suite.Extra
  & $compilerPath @common @sources @extra -o $binary
  if ($LASTEXITCODE -ne 0) { throw "Falhou a compilacao de $($suite.Name)" }
  & $binary
  if ($LASTEXITCODE -ne 0) { throw "Falhou $($suite.Name)" }
}

foreach ($source in @('src/cpp/diagnostics.cpp', 'wearable.ino')) {
  & $compilerPath @common -x c++ -fsyntax-only (Join-Path $firmwareDir $source)
  if ($LASTEXITCODE -ne 0) { throw "Falhou verificacao C++ de $source" }
}
Write-Output 'Diagnostico e sketch: sintaxe C++ nativa OK (nao substitui compilacao ESP32)'
node (Join-Path $PSScriptRoot 'test_diagram.js')
if ($LASTEXITCODE -ne 0) { throw 'Falhou o teste do diagrama' }
