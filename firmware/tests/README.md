# Testes do wearable

Cada sketch usa diretamente os módulos de `firmware/wearable/src`. Mantém as pastas dos sketches dentro do projeto para que os caminhos relativos continuem válidos. Ao compilar, cada teste inclui apenas os módulos de que precisa.

## Preparar e carregar

Abre o `.ino` dentro da pasta com o mesmo nome. No Arduino IDE, seleciona **ESP32 Dev Module** e a porta da LILYGO, carrega o sketch e abre o **Monitor Série a 115200 baud**. Usa a [pinagem do wearable](../../hardware/wiring.md) para ligar o componente. O OLED requer Adafruit GFX e Adafruit SSD1306, o GPS requer TinyGPS++ e o LoRaWAN requer RadioLib 8.

## O que observar

| Sketch | Procedimento e resultado esperado |
| --- | --- |
| [Botão](teste_botao/teste_botao.ino) | Envia `j` para iniciar uma janela de 7 s. Num ensaio, solta o botão antes dos 2 s e observa que a janela termina sem cancelamento. Noutro, mantém o botão premido por pelo menos 2 s e confirma a mensagem de cancelamento. Repete com a pressão iniciada perto do fim da janela, verificando que pode ser concluída após o prazo. Fora da janela, faz três cliques consecutivos e confirma a mensagem de SOS. |
| [OLED](teste_oled/teste_oled.ino) | A sequência arranca automaticamente. Observa o logótipo (3 s), a animação de inicialização (10 s), `OK` e `PENDENTE` para cada um dos quatro testes de arranque (2 s por mensagem) e o ecrã de indicadores (10 s) com valores simulados, incluindo todos os indicadores indisponíveis. Verifica as três suspeitas (7 s cada, de `7 s` a `1 s`), «A cancelar...», «Ativo» e «Cancelado» (5 s cada para estes dois últimos), seguidos do regresso ao ecrã normal. Envia `r` para repetir. |
| [GPS](teste_gps/teste_gps.ino) | Começa num local com céu aberto. Confirma a chegada de NMEA e aguarda uma posição válida. Compara a latitude e a longitude com o local e verifica idade, satélites e HDOP. Ao perder o fix, o teste distingue dados NMEA sem posição válida de uma interrupção do fluxo de dados. |
| [ECG](teste_ecg/teste_ecg.ino) | Usa um simulador de ECG com ritmo conhecido e compara os BPM estimados. Observa a validade do sinal, taxa de amostragem (alvo de 200 Hz) e lacunas. Para testar a suspeita, deixa estabilizar a referência e aplica uma mudança sustentada superior ao limiar configurado (por exemplo, de 60 para 110 BPM). Aguarda a mensagem de alteração cardíaca. O sketch fornece ao ECG uma leitura simulada de acelerómetro em repouso. Se o sinal se tornar inadequado, espera que o BPM deixe de ser apresentado como válido. |
| [Acelerómetro](teste_acelerometro/teste_acelerometro.ino) | Em repouso, a magnitude deve ficar próxima de 1 g. Roda o sensor para comparar os eixos X, Y e Z em g e mV. Usa movimentos normais como controlo e confirma a ausência de eventos de queda. Numa montagem protegida, testa a sequência de baixa gravidade, impacto e imobilidade descrita no Monitor Série e procura `QUEDA DETETADA`. A saída inclui a taxa de amostragem (alvo de 100 Hz) e lacunas. |
| [Buzzer](teste_buzzer/teste_buzzer.ino) | Envia `v` para ouvir o aviso de suspeita (0,5 s ligado, 1 s desligado). Envia `a` para ouvir o SOS em Morse seguido de alarme periódico (1 s ligado, 5 s desligado) e verifica o silêncio ao fim de 30 s. Envia `s` durante um ensaio para confirmar a paragem manual imediata. |
| [LoRaWAN](teste_lora/teste_lora.ino) | Segue a sequência abaixo para comprovar o ACK inicial, o uplink de emergência simulado e a receção de `RESET_NORMAL`. |
| [Simulação](teste_simulacao/teste_simulacao.ino) | Testa o percurso do wearable até à central com sensores simulados e com o botão, buzzer e rádio reais. |

## Sequência LoRaWAN

Usa uma aplicação de teste na TTN sem encaminhamento para a central de operação. A emergência, a posição e os BPM deste sketch são fictícios. Liga a antena LoRa antes de alimentar a LILYGO. O módulo de rádio usa o ficheiro local `firmware/wearable/src/headers/credentials.h`. Usa a placa correspondente à identidade OTAA desse ficheiro e preserva a NVS com **Erase All Flash Before Sketch Upload = Disabled**. Segue a [configuração de Classe C na TTN](https://www.thethingsindustries.com/docs/hardware/devices/configuring-devices/class-c/) e as [notas sobre persistência do wearable](../wearable/README.md#devnonce-e-prevenção-de-reutilização).

1. No Monitor Série, aguarda `OTAA joined: nova sessao` e `Connectivity probe acknowledged by network`. O primeiro confirma um novo join e identifica o DevAddr e o DevNonce. O segundo confirma o ACK do uplink de arranque. Em dois arranques sucessivos, verifica um novo join em cada um e a progressão do DevNonce.
2. Envia `e`. Confirma `Emergency: Class C active` no Monitor Série e um uplink **FPort 3, tipo 2** em **Live data** do dispositivo na TTN. O `event_id` deve coincidir com o ID mostrado no Monitor Série. Sem formatter, o segundo byte do payload é `02` e os bytes 5 a 8 contêm o ID em big-endian.
3. Em **Messaging → Schedule downlink**, envia o comando não confirmado no **FPort 4**. Seleciona payload hexadecimal e introduz `52455345545F4E4F524D414C`, que corresponde a `RESET_NORMAL`. [Guia da TTN para enfileirar o downlink](https://www.thethingsindustries.com/docs/getting-started/3-try-starter-kit/control-remotely/).
4. Confirma `Received RESET_NORMAL downlink` e `RESET_NORMAL: Class A restored` na placa. Em **Live data**, confirma que chegou um uplink **FPort 3, tipo 5** com o mesmo `event_id`. A confirmação da fila na TTN e o contador local de envios são observações intermédias. A entrega fica verificada quando estas mensagens são observadas nos dois lados.

O ensaio LoRaWAN usa o módulo de rádio e o codificador binário do wearable. O gestor de emergência é simulado para gerar a confirmação sem os outros periféricos. A persistência do estado de emergência e a reposição pela central pertencem ao ensaio integrado.

## Simulação de ponta a ponta

Carrega `teste_simulacao.ino` com o botão, buzzer e antena LoRa ligados. Usa uma placa de teste com a identidade TTN correspondente a `firmware/wearable/src/headers/credentials.h` e conserva a NVS com **Erase All Flash Before Sketch Upload = Disabled**. Configura o [webhook e os downlinks](../../central/backend/TTN_DOWNLINK.md) na central de teste. Na interface Wearable da central, seleciona **Modo real** e associa o DevEUI e o ID TTN da placa na secção **Dispositivos**. Os dados são fictícios e chegam à central pelo webhook TTN.

Após estabelecer sessão LoRaWAN e entrar em modo normal, o sketch sorteia um cenário a cada **90 s**. Há **20%** de probabilidade de queda (72 BPM), **20%** de alteração cardíaca (118 BPM) e **60%** de valores normais (72 BPM). Os sorteios param durante a suspeita e a emergência. A contagem recomeça quando o wearable regressa ao modo normal. O heartbeat de teste é enviado a cada **60 s** fora de emergência, com a primeira emissão periódica habilitada 60 s após a adesão à rede. Os dois intervalos são configuráveis no início do sketch.

| Cenário a observar | Resultado esperado na central |
| --- | --- |
| Telemetria normal | `heartbeat` com BPM, referência e posição GPS fictícia (38,722300, −9,139300). A sonda de arranque também usa o formato de heartbeat. |
| Pressão contínua de 2 s iniciada durante a janela de suspeita de 7 s | `cancelled` com a causa, `event_id` e tempo até ao cancelamento. O histórico regista o cancelamento. |
| Suspeita que expira | `automatic_alarm` com `event_id` e a causa sorteada. A central abre um incidente para o dispositivo. |
| Operador assume o acompanhamento e seleciona **Enviar RESET_NORMAL** | A placa volta à Classe A, silencia o buzzer e envia `reset_normal` com o mesmo `event_id`. A central marca o comando como confirmado. O encerramento do incidente é uma ação separada do operador. |

Compara `payload_hex` no Monitor Série com os bytes do uplink em FPort 3 na TTN. Depois confirma o tipo, causa, ID, BPM e posição apresentados na central. As linhas `Uplink tentativa` mostram os valores imediatamente antes do envio e as linhas `[SIM]` mostram o cenário sorteado. O protocolo representa zero como BPM ausente num cancelamento.

A simulação guarda a emergência ativa em `guardian_sim` na NVS. Uma emergência simulada persiste ao reiniciar este sketch e mantém-se até receber `RESET_NORMAL`. O contador de IDs é partilhado com o firmware principal para conservar a sequência para a mesma placa e identidade TTN.
