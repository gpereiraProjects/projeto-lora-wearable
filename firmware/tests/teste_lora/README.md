# Teste LoRaWAN do wearable

O grupo confirmou o percurso integrado do protótipo atual, incluindo uplink com fix GPS e reposição completa pelo dashboard. Os resultados datados abaixo mantêm-se como registo histórico do ensaio isolado e não constituem validações abertas da montagem atual.

Este ensaio verifica a comunicação entre a LILYGO e a The Things Network (TTN) através de um gateway LoRaWAN. O percurso inclui o join OTAA, o ACK da sonda de arranque, o envio de um alarme de queda simulado, a receção de `RESET_NORMAL` em Classe C e a confirmação do regresso à Classe A.

O sketch [`teste_lora.ino`](teste_lora.ino) usa o módulo LoRaWAN e o codificador de payload do wearable. A queda, os BPM e a posição GPS são simulados. Do lado do wearable, são suficientes a placa com a antena LoRa e uma ligação USB ao computador para carregar o sketch e usar o Monitor Série. A integração com a central e a persistência do estado de emergência fazem parte do ensaio de [simulação de ponta a ponta](../README.md#simulação-de-ponta-a-ponta).

## Preparação

1. Com a LILYGO desligada, liga a antena LoRa. Liga a placa ao computador por USB.
2. Na [consola europeia da TTN](https://eu1.cloud.thethings.network/console/), abre **Gateways** e confirma que o gateway do projeto, **SenseCAP M2**, aparece como **Connected**.
3. Abre **Applications → grupo4-pratica2 → End devices → lilygo-teste**, a aplicação e o dispositivo usados no ensaio de 24 de novembro de 2026. Se usares outra placa, seleciona o dispositivo que corresponde à sua identidade OTAA. Usa uma aplicação de teste sem encaminhamento para a central de operação para evitar registar o alarme fictício como uma ocorrência real.
4. No dispositivo, abre **General settings → Network layer → LoRaWAN class capabilities**, ativa **Supports class C** se necessário e guarda. Depois abre **Live data**. O novo join ao arrancar aplica a configuração à sessão do ensaio. [Configuração de Classe C na TTN](https://www.thethingsindustries.com/docs/hardware/devices/troubleshooting/)
5. No Arduino IDE, abre [`teste_lora.ino`](teste_lora.ino) na pasta original do projeto para manter os caminhos para os módulos partilhados. Seleciona **Tools → Board → ESP32 Dev Module** e **Tools → Port → porta da LILYGO**. O sketch requer **RadioLib 8** e o ficheiro local `firmware/wearable/src/headers/credentials.h`, com as credenciais OTAA do dispositivo selecionado.
6. Mantém **Tools → Erase All Flash Before Sketch Upload → Disabled** para conservar a persistência OTAA na NVS. Faz **Upload** e abre o **Monitor Série a 115200 baud**. Se precisares de ver as primeiras linhas depois de abrir o monitor, prime **RST/EN** uma vez. [Persistência do DevNonce no wearable](../../wearable/README.md#rede-airtime-e-persistencia)

## Procedimento

### 1. Confirmar o join OTAA e o ACK

No Monitor Série, aguarda estas mensagens:

```text
OTAA joined: nova sessao DevAddr=... DevNonce=...
Connectivity probe acknowledged by network
```

Em **Live data**, confirma a aceitação do join, o encaminhamento do `join-accept` e a receção da sonda na mesma sessão, identificada pelo `DevAddr`. A sonda é um uplink confirmado em **FPort 3** do tipo `heartbeat` (`04`). Sem formatter, o payload começa por `01 04`. A mensagem do Monitor Série ou o estado `ACK=recebido` confirma a receção do ACK na placa. Aguarda essa confirmação antes de enviar `e`.

### 2. Disparar a emergência simulada

No Monitor Série, envia `e` uma vez. Anota o ID em `Emergencia de teste em fila, id=...` e confirma `Emergency: Class C active`. O sketch aceita uma emergência por arranque.

Em **Live data**, aguarda o evento **Forward uplink data message** em **FPort 3**, do tipo `automatic_alarm` (`02`) e com o indicador de queda `fall_detected` ativo. O payload em bytes começa por `01 02 01`. Os bytes 5 a 8 contêm o `event_id` em ordem big-endian e devem corresponder ao ID do Monitor Série. [Formato do payload](../../../protocol/README.md)

### 3. Enviar `RESET_NORMAL` pela TTN

Depois de confirmar a chegada do alarme à TTN, abre **Messaging → Schedule downlink** no mesmo dispositivo e preenche os campos seguintes. [Agendamento de downlinks na TTN](https://www.thethingsindustries.com/docs/getting-started/3-try-starter-kit/control-remotely/)

| Campo | Valor |
| --- | --- |
| **Insert mode** | **Push to downlink queue (append)**, para preservar a fila existente |
| **FPort** | `4` |
| **Confirmed** | Desativado |
| **Payload type** | **Bytes** |
| **Payload** | `52 45 53 45 54 5F 4E 4F 52 4D 41 4C` |

Carrega em **Schedule downlink**. Os 12 bytes correspondem ao texto ASCII `RESET_NORMAL`. O Monitor Série deve mostrar a receção do comando e o regresso à Classe A:

```text
Received RESET_NORMAL downlink
RESET_NORMAL aceite no ensaio. Confirmacao tipo 5 em fila, id=...
RESET_NORMAL: Class A restored
```

### 4. Confirmar a resposta na TTN

Em **Live data**, procura um novo **Forward uplink data message** em **FPort 3** do tipo `reset_normal` (`05`). O payload em bytes começa por `01 05`. Compara o `event_id` com o do alarme. O ensaio passa quando a placa confirma o regresso à Classe A e a TTN recebe o tipo `05` com o mesmo ID do tipo `02`.

Para repetir o ensaio, reinicia a placa mantendo a NVS. Se também quiseres validar a persistência OTAA, regista o `DevNonce` da linha `OTAA joined` em dois arranques sucessivos e confirma a sua progressão.

## Resultados de 24 de novembro de 2026

**O ensaio passou.** A TTN recebeu os três uplinks do ensaio. A LILYGO recebeu o ACK da sonda, recebeu e executou `RESET_NORMAL` e voltou à Classe A. O alarme e a sua confirmação foram recebidos na sessão `DevAddr 260BBE2B`, com o mesmo `event_id` decimal `4293900711` (`FF EF B9 A7` em hexadecimal).

| Hora na TTN | Evento observado | Dados observados |
| --- | --- | --- |
| 15:42:03 | Join OTAA aceite | Novo `DevAddr 260BBE2B`. A TTN encaminhou o `join-accept` às 15:42:05. |
| 15:42:09 | Sonda de arranque recebida | FPort `3`, prefixo `01 04`, SF9BW125, RSSI −96 dBm, SNR 10,50 dB. A TTN agendou um downlink e o Monitor Série registou `ACK=recebido`. |
| 15:43:43 | Alarme de queda recebido | FPort `3`, prefixo `01 02 01 03 FF EF B9 A7`, SF7BW125, RSSI −95 dBm, SNR 13,25 dB. |
| 15:44:50 | `RESET_NORMAL` agendado | FPort `4`, bytes ASCII do comando. A receção na placa está registada no Monitor Série. |
| 15:44:51 | Confirmação do reset recebida | FPort `3`, prefixo `01 05 00 03 FF EF B9 A7`, SF7BW125, RSSI −102 dBm, SNR 11,25 dB. |

Excerto do Monitor Série:

```text
15:44:46.827 -> Sessao=ativa ACK=recebido uplinks aceites localmente=2 erro=0
15:44:50.389 -> Received RESET_NORMAL downlink
15:44:50.389 -> RESET_NORMAL aceite no ensaio. Confirmacao tipo 5 em fila, id=4293900711.
15:44:50.389 -> RESET_NORMAL: Class A restored
15:44:57.222 -> Uplink type=5 id=4293900711
15:45:01.842 -> Sessao=ativa ACK=recebido uplinks aceites localmente=3 erro=0
```

A TTN registou a receção da confirmação às 15:44:51. O Monitor Série registou `Uplink type=5` às 15:44:57.222, após a chamada `sendReceive()` da RadioLib. O `event_id` permite associar os dois registos. A progressão do DevNonce fica por verificar em dois arranques com os respetivos valores do Monitor Série.
