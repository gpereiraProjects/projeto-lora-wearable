# Ensaio LoRaWAN com payload FPort 3 fictício

Este sketch histórico usa a LILYGO LoRa32/T3 V1.3 ESP32 + SX1276 para testar uplinks até à TTN com valores fictícios de GPS e BPM. Para testar o módulo de rádio atual, incluindo a receção de `RESET_NORMAL`, usar o [teste LoRaWAN](../teste_lora/README.md). Para testar também a central, usar a [simulação de ponta a ponta](../README.md#simulação-de-ponta-a-ponta). O [firmware principal](../../wearable/README.md) fica numa pasta própria.

**Estado em 18-11-2026:** o utilizador reportou upload concluído na ESP32 pela COM4 e um uplink aceite localmente pela RadioLib, mas sem evento observado na TTN. A versão carregada podia ter restaurado a sessão sem transmitir novo JoinRequest; o diagnóstico foi ajustado, mas ainda não foi carregado nem ensaiado na placa. Ver [`../../../docs/validation.md`](../../../docs/validation.md). Este sketch é separado do firmware final.

## Preparação

1. Confirmar a revisão LILYGO V1.3/SX1276, ligar a antena EU868 e ligar a placa por USB. O ensaio não precisa dos sensores. No Arduino IDE, instalar a plataforma ESP32 e a biblioteca RadioLib, selecionar **ESP32 Dev Module** e a porta série correta. Deixar **Erase All Flash Before Sketch Upload = Disabled** para preservar a NVS.
2. Criar nesta pasta um `credentials.h` local, ignorado pelo Git, com as credenciais do **end device reservado para o ensaio**. O ficheiro precisa de definir `TTN_JOIN_EUI`, `TTN_DEV_EUI` e `TTN_APP_KEY` (16 bytes). Antes de reutilizar `lilygo-teste` ou copiar as suas credenciais, confirmar a compatibilidade dos dados de persistência descrita abaixo. Nunca mostrar a AppKey nem publicar o binário compilado.
3. Identificar claramente os uplinks como **fictícios**. Não tratar os alarmes deste ensaio como incidentes reais nem integrar estes uplinks no dashboard de operação. Para uma futura demonstração ligada ao dashboard, preparar uma identidade de teste própria e definir também uma estratégia de nonces NVS separada por dispositivo.
4. Abrir [`uplink_simulado_fport3.ino`](uplink_simulado_fport3.ino) no Arduino IDE, verificar, carregar e abrir o Monitor Série a **115200 baud**. A pasta já tem o mesmo nome do ficheiro `.ino`. Anotar versões da plataforma e da RadioLib, porta COM e resultado da compilação.

Este sketch requer a API de persistência da **RadioLib 8**. Usa o namespace NVS `lorawan`, com as chaves `persist_v8` (inclui o DevNonce) e `session_v8` (inclui os contadores da sessão). **Restaura apenas `persist_v8`** após `beginOTAA`: para diagnosticar a ligação, faz um novo JoinRequest em cada arranque, usando o próximo DevNonce. Guarda a sessão resultante para manter a NVS coerente com o firmware principal, mas não a restaura neste ensaio. A RadioLib guarda a persistência ao enviar uma tentativa de join, mesmo que não haja resposta da rede. Se existir apenas a chave antiga `nonces`, o sketch **bloqueia o join**, porque esse formato não pode ser interpretado como um buffer da RadioLib 8. Não apagar a flash/NVS nem ativar a opção de apagar toda a flash para contornar o bloqueio. Para este caso, preparar um end device novo na TTN e uma estratégia de NVS isolada por identidade antes de transmitir; a migração dos nonces antigos não está implementada. Se os nonces de um dispositivo já utilizado tiverem sido perdidos, parar e investigar o histórico antes de repetir o ensaio. O sketch faz **uma tentativa de join por arranque** e não faz reset dos nonces na TTN.

## Sequência transmitida

Após um join aceite localmente, o primeiro uplink é imediato. Seguem-se até três outros, com **60 segundos entre tentativas**, e o sketch pára. São **quatro tentativas por arranque**, incluindo as que devolvam erro local. Não reiniciar repetidamente para gerar tráfego. Cada payload tem **24 bytes**, versão **1**, **FPort 3**, em **uplink não confirmado**. Os IDs dos eventos de ensaio são reservados na NVS `simfport3`, num intervalo iniciado por `0xF0000001`, separado do contador do firmware final.

| Ordem | Tipo | Dados fictícios no payload |
| ---: | --- | --- |
| 1 | Heartbeat (`4`) | GPS válido **simulado**: 38,722300, −9,139300; idade 2 s; BPM médio 72, referência 70; `event_id=0`. |
| 2 | Suspeita cancelada (`3`) | Causa queda, mesma posição fictícia, BPM inválido, cancelamento após 3 s; ID de ensaio próprio. Não abre uma emergência ativa. |
| 3 | Alarme automático (`2`) | Possível queda fictícia, mesma posição, BPM médio 85, referência 70; ID próprio. |
| 4 | SOS manual (`1`) | Sem causa automática, mesma posição, BPM médio 78, referência 70; ID próprio. |

Em todos os pacotes o bit de **hora UTC do GPS fica desligado** e os bytes 8–11 valem zero; a hora de receção da TTN continua disponível no envelope. Não inferir que estas coordenadas vieram de um GPS real. A ordem de tipos é uma bateria de cenários independentes, não uma evolução fiel do estado local de emergência do firmware final.

Para o **primeiro heartbeat**, o valor esperado em `payload_hex` é `010400030000000000000000024EDAFCFF748B9C48460200` (Base64 `AQQAAwAAAAAAAAAAAk7a/P90i5xIRgIA`). Este valor foi verificado localmente com o formatter; os outros eventos têm IDs diferentes em cada execução.

O [contrato binário](../../../protocol/README.md) e o [formatter TTN FPort 3](../../wearable/js/ttn_payload_formatter.js) descrevem e descodificam cada campo. Instalar o formatter apenas no contexto de ensaio adequado, tendo em conta que os uplinks históricos FPort 1/2 usam outros formatos.

## O que observar

1. No Monitor Série, registar `Join OTAA novo aceite` com DevNonce ou o erro, depois `Tentativa n/4`, `payload_hex=...`, `f_cnt`, frequência e DR para cada envio. Um resultado positivo da RadioLib **não prova receção na TTN**.
2. Na consola TTN, abrir **Live data** do end device de teste e confirmar o join, cada uplink em **FPort 3 com 24 bytes**, a hora de receção, `f_cnt`, gateway, RSSI, SNR, spreading factor e airtime. Comparar o `frm_payload` descodificado de Base64 com o `payload_hex` do Monitor Série. Se houver formatter, confirmar tipo, flags, ID e valores apresentados.
3. Confirmar nos metadados que os eventos chegaram através do **SenseCAP M2**. Este ensaio termina na TTN. O percurso MQTT até ao backend é exercitado na [simulação de ponta a ponta](../README.md#simulação-de-ponta-a-ponta).
4. Reiniciar **sem apagar a NVS** e confirmar no Monitor Série que a persistência RadioLib 8 foi restaurada e que a nova tentativa OTAA não é rejeitada por reutilização de DevNonce. Registar separadamente os resultados observados em [`../../../docs/validation.md`](../../../docs/validation.md).

Se houver erro de compilação, guardar a mensagem e as versões das bibliotecas sem incluir o conteúdo de `credentials.h`.
