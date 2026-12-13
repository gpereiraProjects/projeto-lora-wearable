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
  @{ Name = "test_sensors"; Sources = @("tests/test_sensors.cpp", "src/cpp/ecg.cpp", "src/cpp/accelerometer.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp") },
  @{ Name = "test_fall_ml_off"; Sources = @("tests/test_fall_ml.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=0"); Args = @((Join-Path $PSScriptRoot 'fixtures/fall_ml_golden.csv')) },
  @{ Name = "test_fall_ml_shadow"; Sources = @("tests/test_fall_ml.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=1"); Args = @((Join-Path $PSScriptRoot 'fixtures/fall_ml_golden.csv')) },
  @{ Name = "test_fall_ml_active"; Sources = @("tests/test_fall_ml.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=2"); Args = @((Join-Path $PSScriptRoot 'fixtures/fall_ml_golden.csv')) },
  @{ Name = "test_fall_ml_trace_off"; Sources = @("tests/test_fall_ml.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=0", "-DGUARDIAN_FALL_ML_TRACE=1") },
  @{ Name = "test_fall_ml_trace_shadow"; Sources = @("tests/test_fall_ml.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=1", "-DGUARDIAN_FALL_ML_TRACE=1"); Args = @((Join-Path $PSScriptRoot 'fixtures/fall_ml_golden.csv')) },
  @{ Name = "test_fall_ml_trace_active"; Sources = @("tests/test_fall_ml.cpp", "src/cpp/fall_classifier.cpp", "src/cpp/fall_classifier_engine.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=2", "-DGUARDIAN_FALL_ML_TRACE=1"); Args = @((Join-Path $PSScriptRoot 'fixtures/fall_ml_golden.csv')) },
  @{ Name = "test_radio"; Sources = @("tests/test_radio.cpp", "src/cpp/payload.cpp") },
  @{ Name = "test_radio_production"; Sources = @("tests/test_radio.cpp", "src/cpp/payload.cpp"); Extra = @("-DGUARDIAN_DEMONSTRACAO=0") },
  @{ Name = "test_display"; Sources = @("tests/test_display.cpp") },
  @{ Name = "test_diagnostics"; Sources = @("tests/test_diagnostics.cpp"); Extra = @("-DGUARDIAN_FALL_ML_TRACE=0") },
  @{ Name = "test_diagnostics_shadow"; Sources = @("tests/test_diagnostics.cpp"); Extra = @("-DGUARDIAN_FALL_ML_MODE=1", "-DGUARDIAN_FALL_ML_TRACE=0") },
  @{ Name = "test_diagnostics_trace"; Sources = @("tests/test_diagnostics_trace.cpp"); Extra = @("-DGUARDIAN_FALL_ML_TRACE=1") },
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
  & $binary @($suite.Args)
  if ($LASTEXITCODE -ne 0) { throw "Falhou $($suite.Name)" }
}

foreach ($source in @('src/cpp/diagnostics.cpp', 'wearable.ino')) {
  & $compilerPath @common -x c++ -fsyntax-only (Join-Path $firmwareDir $source)
  if ($LASTEXITCODE -ne 0) { throw "Falhou verificacao C++ de $source" }
}
Write-Output 'Diagnostico e sketch: sintaxe C++ nativa OK (nao substitui compilacao ESP32)'

# Compilar lorawan.cpp com a RadioLib instalada, em vez do seu duplo de teste.
# As APIs ESP32/Arduino continuam simuladas; acessos protected e assinaturas da
# RadioLib sao verificados pelo compilador contra os headers reais.
$radioSource = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Arduino/libraries/RadioLib/src'
if (!(Test-Path (Join-Path $radioSource 'RadioLib.h'))) { throw 'Instalar RadioLib 8.0.0 no Arduino antes da verificacao de API' }
foreach ($profile in @(1, 0)) {
  & $compilerPath "-I$radioSource" @common -fsyntax-only -DARDUINO=10819 -DARDUINO_ARCH_ESP32 "-DGUARDIAN_DEMONSTRACAO=$profile" `
    -include (Join-Path $PSScriptRoot 'host/radiolib_api_support.h') (Join-Path $firmwareDir 'src/cpp/lorawan.cpp')
  if ($LASTEXITCODE -ne 0) { throw "Falhou verificacao com headers reais da RadioLib (perfil $profile)" }
}
Write-Output 'LoRaWAN: headers reais RadioLib, perfis demonstracao/producao OK'
node (Join-Path $PSScriptRoot 'test_diagram.js')
if ($LASTEXITCODE -ne 0) { throw 'Falhou o teste do diagrama' }
