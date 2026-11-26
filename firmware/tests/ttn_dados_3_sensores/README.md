# Ensaio de rádio LoRaWAN: LILYGO T3 V1.3 → TTN

**Registo histórico.** Este sketch envia apenas o texto `TEST`. O utilizador reportou o envio no OLED e a captura da TTN registou o join, sem registo desse uplink. O [teste LoRaWAN atual](../teste_lora/README.md) usa RadioLib 8 e tem resultados de uplink e downlink FPort 3/4 confirmados em 24 de novembro.

## 1. Confirmar a placa

Verificar que a serigrafia/etiqueta da placa indica **LILYGO T3 ou LoRa V1.3, ESP32, SX1276, 868 MHz**. Instalar a antena de 868 MHz antes de transmitir. A pinagem abaixo vem da definição oficial `T3_V1_3_SX1276` da LILYGO; uma V1.6 ou outra revisão requer alteração no firmware.

| Função | GPIO |
| --- | ---: |
| Rádio SCK / MISO / MOSI / CS | 5 / 19 / 27 / 18 |
| Rádio DIO0 / RESET / DIO1 | 26 / 14 / 33 |
| OLED I²C SDA / SCL | 21 / 22 |

## 2. Registar o dispositivo na TTN

1. Entrar no cluster europeu da [consola TTN](https://console.cloud.thethings.network/), abrir a **aplicação do vosso grupo** e escolher **End devices → Register end device**. Se a aplicação ainda não existir, criá-la primeiro na organização da unidade curricular.
2. Escolher **Enter end device specifics manually**. Selecionar **Europe 863–870 MHz (SF9 for RX2 – recommended)**, **LoRaWAN 1.0.3** e **Regional Parameters RP001 1.0.3 revision A** (ou a opção 1.0.3 equivalente mostrada pela consola). Ativação **OTAA**.
3. O módulo LILYGO é programável. Escolher um **JoinEUI/AppEUI** aceite pela consola e usar exatamente o mesmo valor no firmware. Gerar na TTN um **DevEUI** único e uma **AppKey**. Escolher um *End device ID* único e registar.
4. Este sketch não guarda os nonces OTAA na NVS. Para repetir o ensaio após reinícios, usar um end device de teste separado ou primeiro acrescentar persistência; não o alternar com os sketches que guardam nonces no dispositivo `lilygo-teste`. Consultar os eventos TTN se aparecer `DevNonce has already been used`.

O **Gateway EUI** `2CF7F11073400154` identifica o SenseCAP, não esta placa. Não o usar como DevEUI.

## 3. Preparar o Arduino IDE e as credenciais

1. Instalar [Arduino IDE](https://www.arduino.cc/en/software) e o pacote de placas [Arduino ESP32](https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html). Em **Tools → Board**, escolher **ESP32 Dev Module** e selecionar a porta USB da placa.
2. Este sketch usa a API antiga de inicialização da **RadioLib**. Para reprodução histórica, usar uma versão compatível com essa API, **Adafruit SSD1306** e **Adafruit GFX Library**. Para trabalhar com RadioLib 8, seguir o teste LoRaWAN indicado acima.
3. Confirmar que o ficheiro local `credentials.h` define `TTN_JOIN_EUI`, `TTN_DEV_EUI` e `TTN_APP_KEY` para o mesmo end device. Não existe `credentials.example.h` nesta pasta; não enviar a AppKey neste chat nem adicioná-la ao Git.
4. O ficheiro principal é [`lorawan_ttn_test.ino`](lorawan_ttn_test.ino), mas a pasta chama-se `ttn_dados_3_sensores`. Antes de compilar no Arduino IDE, colocar o sketch e o `credentials.h` local numa pasta chamada `lorawan_ttn_test` ou fazer coincidir os dois nomes. Compilar, carregar e abrir **Serial Monitor** a **115200 baud**. O OLED apresenta o estado básico; se não for detetado em `0x3C`, o teste continua pelo monitor série.

Se o carregamento terminar mas o Monitor Série ficar vazio, confirmar que está selecionada a mesma porta USB usada para carregar, abrir o monitor a 115200 e premir **RST/EN** na placa (não BOOT). A primeira mensagem esperada é `BOOT: teste LoRaWAN iniciado`. O firmware repete os erros de arranque a cada cinco segundos, para que possam ser lidos mesmo após abrir o monitor. Se nem `BOOT` aparecer após RST, testar a porta/USB e um programa mínimo que imprima pelo Serial antes de investigar a TTN.

Se o Monitor Série mostrar `boot:0x3 (DOWNLOAD_BOOT...)` e `waiting for download`, o ESP32 entrou no modo de programação e o firmware não está a correr. Soltar o botão BOOT, desligar fios externos do GPIO0 se existirem e premir apenas **RST/EN**. Se continuar, fechar o Monitor Série, desligar e voltar a ligar o USB sem premir botões, e abrir novamente o monitor. O arranque normal indica `SPI_FAST_FLASH_BOOT` e deve ser seguido das mensagens do teste. A [Espressif explica que GPIO0 em nível baixo no reset força o modo de programação](https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html).

## 4. Verificar o resultado

Na TTN, abrir **End device → Live data** antes de ligar/reiniciar a placa. Procurar, por ordem:

1. *Join request* e *join accept*; no monitor série/OLED, `Join concluido`.
2. Um *uplink* na **porta 1** com payload hexadecimal `54 45 53 54`, texto ASCII `TEST` e Base64 `VEVTVA==`. A placa faz até **três tentativas**: uma após o *join* e as restantes com **10 minutos** de intervalo; depois para. É um *unconfirmed uplink*; `Uplink enviado` no monitor série confirma a chamada local, enquanto o evento TTN confirma a receção pela rede.
3. Nos metadados do *uplink*, verificar se o gateway recebido é o SenseCAP M2 pretendido. Outro gateway TTN também pode receber a mensagem, pelo que um *uplink* na aplicação não prova, isoladamente, a passagem pelo M2.

Se o *join request* não surgir, confirmar antena, modelo da placa, pinagem, plano EU868, alimentação e proximidade ao gateway. Se surgir mas não houver *join accept*, conferir JoinEUI, DevEUI, AppKey, versão LoRaWAN e eventuais rejeições de DevNonce; consultar os erros em **Live data**. Se aparecer `Falha no radio`, confirmar especialmente RESET e DIO0 da revisão V1.3. Não insistir com reinícios rápidos que gerem muitos pedidos de *join*.

Este teste não envia dados dos sensores do projeto e não demonstra ainda a integração MQTT com o computador. O intervalo e o payload são apenas para validar a ligação por rádio dentro da política de utilização da TTN.

## Referências

- [Pinagem oficial LILYGO T3 V1.3 SX1276](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/examples/OLED/SSD1306UiDemo/utilities.h)
- [Exemplo LoRaWAN da RadioLib](https://github.com/jgromes/RadioLib/tree/master/examples/LoRaWAN/LoRaWAN_Starter)
- [RadioLib: versões LoRaWAN e chaves OTAA](https://github.com/jgromes/RadioLib/wiki/LoRaWAN:-versions-and-revisions)
- [Registo manual OTAA na TTN](https://www.thethingsindustries.com/docs/hardware/devices/adding-devices/manual/otaa/)
- [Resolução de problemas de dispositivos TTN](https://www.thethingsindustries.com/docs/hardware/devices/troubleshooting/)
