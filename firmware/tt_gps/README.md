# ESP32 RoboMaster TT + NEO-M8N — Fase 1

GPS e heartbeat a cada 2 s. Sem ponte UART com o Tello e sem comandos de voo.
O ESP32 usa a rede principal/interface A do PC; a interface B permanece no AP
Tello. Ver [bancada com duas interfaces](../../central/backend/docs/drone-bench-phase1.md).

## Hardware e dependências

- NEO-M8N TX → **GPIO26 / UART2 RX**, GND comum; TX ESP32 não usado. Exemplo: 9600 baud, 8N1. Usar níveis UART compatíveis com 3,3 V e alimentação adequada ao breakout.
- RGB nativo: **R=32, G=33, B=25**, três saídas PWM, conforme [pinout oficial](https://github.com/RoboMaster/RMTT_Libs/blob/master/RMTT_RGB.h). LEDC nativo adaptado aos cores **2.x/3.x**, sem RMTT_Libs.
- Não inicializar matriz, ToF, `Drone` ou I²C: GPIO26 é também SCL nesses periféricos. Não usar GPIO16/17 da flash nem Serial1 interna RX23/TX18 para GPS.
- Flash **2 MB**; manter `esp32:esp32:esp32:FlashSize=2M,PartitionScheme=minimal` de `sketch.yaml`.
- Dependência externa: **TinyGPSPlus 1.0.3**. Passar `--library` para selecionar a instalação exata se houver bibliotecas semelhantes.
- Core de referência instalado: **esp32:esp32 3.3.12**. O caminho 2.x usa a API LEDC antiga e deve ser compilado com o core 2.x escolhido antes de upload.

## Configuração e diagnóstico

Criar `guardian_tt_config.h` a partir de `config.example.h`, ou gerar o token com
`npm run device:tt:provision` em `central/backend` (não sobrescreve config existente).
Configurar SSID/password da rede A, URL HTTPS para o IPv4 A do PC:3443, token
Bearer e CA PEM emissora do certificado. O backend recebe só o SHA-256 do token.
Não partilhar o config nem o binário. O exemplo sem credenciais compila mas
fica parado antes de iniciar comunicações.

NTP continua ativo. Na sua ausência, duas observações UTC GNSS recentes, com
checksum válido, data válida e progressão coerente podem inicializar o relógio
ainda não acertado. NTP tem prioridade quando chegar. GNSS é uma fonte local de
hora, não autenticação GNSS; a validação TLS continua obrigatória.

A 115200 baud, o arranque mostra core, motivo de reset e tamanho RX efetivo
(pedido: 2048 bytes). A cada 10 s: caracteres NMEA, `passedChecksum`,
`failedChecksum`, Wi-Fi/IPv4/gateway/RSSI, origem do relógio, mínimo de stack da
tarefa HTTPS e heap livre. Erros HTTP incluem até 160 bytes de resposta, com
leitura limitada em tempo. LED: vermelho sem Wi-Fi, amarelo sem fix recente,
verde com fix recente. A cor não confirma aceitação HTTP; verificar HTTP 202/200.

## Compilação sem segredos nem artefactos no projeto

Executar na raiz. O core e a biblioteca indicados devem estar instalados.
O comando usa uma cópia temporária com config de teste e não faz upload.

```powershell
$cli = 'C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe'
$tinyGps = 'C:/Users/USER\OneDrive\Documentos\Arduino\libraries\TinyGPSPlus'
$taskRoot = Join-Path $env:TEMP ('guardian-tt-build-' + [guid]::NewGuid().ToString('N'))
$sketch = Join-Path $taskRoot 'tt_gps'
try {
  New-Item -ItemType Directory -Path $sketch | Out-Null
  Copy-Item .\firmware\tt_gps\tt_gps.ino, .\firmware\tt_gps\config.example.h -Destination $sketch
  $config = (Get-Content .\firmware\tt_gps\config.example.h -Raw).Replace('"CHANGE_ME"', '"compile-test-only-0000000000000000"')
  Set-Content (Join-Path $sketch 'guardian_tt_config.h') $config -Encoding utf8
  & $cli compile --fqbn 'esp32:esp32:esp32:FlashSize=2M,PartitionScheme=minimal' --library $tinyGps --build-path (Join-Path $taskRoot 'build') --output-dir (Join-Path $taskRoot 'output') $sketch
  if ($LASTEXITCODE -ne 0) { throw 'Compilação TT falhou' }
} finally {
  $resolved = [IO.Path]::GetFullPath($taskRoot)
  $tempPrefix = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
  if ($resolved.StartsWith($tempPrefix, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf).StartsWith('guardian-tt-build-')) {
    Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
  }
}
```

Contrato e ensaios físicos: [GPS TT](../../central/backend/docs/esp32-tt-gps.md).
