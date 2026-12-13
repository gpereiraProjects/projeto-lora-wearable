# ESP32 RoboMaster TT + NEO-M8N — Fase 1

GPS e heartbeat a cada 2 s. O ESP32 usa a rede principal, na interface A do PC. No modo direto, a interface B liga o PC ao AP do Tello. O sketch também inclui uma ponte UDP/UART para o modo router, independente da ingestão GPS. [Runbook do drone](../../central/RUNBOOK-DRONE.md) · [Bancada com duas interfaces](../../central/backend/docs/drone-bench-phase1.md)

## Hardware e dependências

- NEO-M8N TX → **GPIO26 / UART2 RX**, GND comum; TX ESP32 não usado. Exemplo: 9600 baud, 8N1. Usar níveis UART compatíveis com 3,3 V e alimentação adequada ao breakout.
- RGB nativo: **R=32, G=33, B=25**, três saídas PWM, conforme [pinout oficial](https://github.com/RoboMaster/RMTT_Libs/blob/master/RMTT_RGB.h). LEDC nativo adaptado aos cores **2.x/3.x**, sem RMTT_Libs.
- Não inicializar matriz, ToF, `Drone` ou I²C: GPIO26 é também SCL nesses periféricos. Não usar GPIO16/17 da flash nem Serial1 interna RX23/TX18 para GPS.
- Selecionar **ESP32 Dev Module**, flash **2 MB** e partição **Minimal**. O FQBN em [`sketch.yaml`](sketch.yaml) é `esp32:esp32:esp32:FlashSize=2M,PartitionScheme=minimal`. A COM do ficheiro é uma referência. Confirmar a porta local antes de gravar.
- Dependência externa: **TinyGPSPlus 1.0.3**. Passar `--library` para selecionar a instalação exata se houver bibliotecas semelhantes.
- Mínimo exigido pelo sketch: **Arduino-ESP32 2.0.17**. O ramo 2.x usa canais LEDC e o 3.x usa LEDC por pino. A versão de referência é **3.3.12**.

## Configuração e diagnóstico

Criar `guardian_tt_config.h` a partir de `guardian_tt_config.example.h`, ou gerar o token com
`npm run device:tt:provision` em `central/backend` (não sobrescreve config existente).
Configurar o SSID e a palavra-passe da rede A, o URL `https://<TT_HTTPS_HOST>:3443/api/ingest/drones/drone-tt-01/gps`, `<GUARDIAN_DEVICE_TOKEN>` e a CA emissora do certificado. O proxy e o backend validam o Bearer apresentado contra o SHA-256 configurado em `DRONE_TT_TOKEN_SHA256`.
Não partilhar o config nem o binário. O exemplo sem credenciais compila mas
fica parado antes de iniciar comunicações.

NTP continua ativo. Na sua ausência, duas observações UTC GNSS recentes, com
checksum válido, data válida e progressão coerente podem inicializar o relógio
ainda não acertado. NTP tem prioridade quando chegar. GNSS é uma fonte local de
hora, não autenticação GNSS; a validação TLS continua obrigatória.

A ponte do modo router aceita mensagens UDP na porta 8889 com `GUARDIAN_TELLO_BRIDGE_TOKEN` de pelo menos 16 caracteres e um comando da lista permitida no sketch. O backend usa o mesmo valor em `TELLO_RELAY_TOKEN`. A ponte encaminha por UART1 interna (RX23/TX18 a 1 Mbit/s) e responde ao remetente. O token da ponte é independente do Bearer GPS e circula em UDP, sem TLS. O sketch também cria um AP com `GUARDIAN_TT_AP_SSID` e `GUARDIAN_TT_AP_PASSWORD`.

A 115200 baud, o arranque mostra core, motivo de reset e tamanho RX efetivo
(pedido: 2048 bytes). A cada 10 s: caracteres NMEA, `passedChecksum`,
`failedChecksum`, Wi-Fi/IPv4/gateway/RSSI, origem do relógio, mínimo de stack da
tarefa HTTPS e heap livre. Erros HTTP incluem até 160 bytes de resposta, com
leitura limitada em tempo. LED: vermelho sem Wi-Fi, amarelo sem fix recente,
verde com fix recente. A cor não confirma aceitação HTTP; verificar HTTP 202/200.

## Compilação sem segredos nem artefactos no projeto

Executar na raiz, com o `arduino-cli` no `PATH`. Instalar a versão do core a testar e indicar a pasta local da biblioteca TinyGPSPlus.
O comando usa uma cópia temporária com config de teste e não faz upload.

```powershell
$cli = (Get-Command arduino-cli -ErrorAction Stop).Source
$tinyGps = '<CAMINHO_DA_BIBLIOTECA_TINYGPSPLUS>'
$taskRoot = Join-Path $env:TEMP ('guardian-tt-build-' + [guid]::NewGuid().ToString('N'))
$sketch = Join-Path $taskRoot 'tt_gps'
try {
  New-Item -ItemType Directory -Path $sketch | Out-Null
  Copy-Item .\firmware\tt_gps\tt_gps.ino, .\firmware\tt_gps\guardian_tt_config.example.h -Destination $sketch
  $config = (Get-Content .\firmware\tt_gps\guardian_tt_config.example.h -Raw).Replace('"CHANGE_ME_DEV_ONLY"', '"compile-test-only-0000000000000000"')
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

## Estado de implementação e evidência

HTTPS autenticado, validação TLS, NTP/UTC GNSS, aquisição GPS, ponte UART/UDP router e RGB estão implementados. A ingestão, idempotência e gateway têm testes no backend; os ensaios HTTPS de novembro documentam as revisões então usadas. O grupo confirmou a validação funcional/física da revisão atual, incluindo rede, GNSS, vídeo e voo supervisionado. [Validações concluídas](../../docs/validation.md#validações-funcionais-e-físicas-concluídas).
