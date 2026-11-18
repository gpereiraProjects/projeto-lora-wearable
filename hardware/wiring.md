# Ligações do wearable

**Estado em 18-11-2026: pinagem definida em `firmware/src/src/headers/config.h`, ainda por confirmar na montagem e por ensaiar na LILYGO.** Usar o esquema da revisão impressa na placa e verificar os terminais dos módulos reais. Os GPIO dos ensaios anteriores não comprovam funcionamento dos três sensores em conjunto.

Para a placa informada pelo grupo, **LILYGO LoRa32/T3 V1.3 ESP32 + SX1276**, a [pinagem publicada pela LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/docs/en/t3_v13_sx1276/t3_v13_sx1276.md) identifica os GPIO do rádio e do OLED abaixo. O [ficheiro de configuração do firmware](../firmware/src/src/headers/config.h) é a referência para os GPIO que o programa efetivamente utiliza.

## Módulos externos e comandos

| Componente | Terminal do módulo → terminal da LILYGO | Função no firmware | Estado elétrico |
| --- | --- | --- | --- |
| DFRobot SEN0213 | Saída analógica → **GPIO36** (ADC1); GND → GND; VCC → alimentação a confirmar | Amostragem ECG e estimativa de BPM | O fabricante indica entrada de 3,3–6 V e saída de 0–3,3 V. Começar pela hipótese de alimentação a 3,3 V e confirmar o funcionamento e a tensão de saída no módulo real. Os elétrodos ligam-se ao SEN0213, não a GPIO da LILYGO. |
| ADXL335 | X → **GPIO4** (ADC2); Y → **GPIO34** (ADC1); Z → **GPIO39** (ADC1); GND → GND; alimentação → terminal correto da **placa breakout**, ainda por identificar | Três leituras analógicas para movimento e possível queda | Se houver `VIN` e `3Vo`/`3V3`, não assumir que ambos são entradas: `VIN` pode alimentar um regulador e `3Vo` ser a sua saída. Consultar a referência da placa antes de escolher entre 3V3 → `VIN` e 3V3 → entrada direta do sensor. Medir a alimentação efetiva, zero e sensibilidade. GPIO4 pertence ao ADC2: não ativar Wi-Fi durante a amostragem. |
| GPS NEO-M8N | TX do GPS → **GPIO17** (RX2 da LILYGO); GND → GND; RX do GPS ← **GPIO16** (TX2 da LILYGO) apenas se for necessário configurar o módulo | Receção NMEA por UART2 a 9600 baud | Confirmar alimentação permitida pela placa GPS e níveis UART compatíveis com 3,3 V. O firmware atual apenas usa os dados recebidos. |
| Botão único, normalmente aberto | Um terminal → **GPIO13**; outro → **GND** | Entrada `INPUT_PULLUP`: solto = alto, premido = baixo | Não precisa de alimentação separada. O código usa-o para ativação, SOS manual e cancelamento da suspeita automática. |
| Buzzer | Entrada de comando ou estágio de acionamento ← **GPIO23**; retorno → GND | Saída digital para avisos e SOS em Morse | O firmware alterna apenas níveis alto/baixo, pelo que o padrão sonoro pressupõe um **buzzer ativo**. Para um buzzer passivo, seria necessário gerar uma frequência no firmware. Confirmar tensão e corrente; decidir ligação direta ou transistor após conhecer o modelo. |

Todos os módulos ligados por sinais elétricos precisam de **massa comum** com a LILYGO. Não atribuir 5 V a uma entrada ADC ou a um GPIO do ESP32. Os terminais adicionais eventualmente presentes nos módulos só devem ser ligados depois de identificar a variante física; o firmware atual não os utiliza.

## Componentes integrados na LILYGO

| Componente | GPIO usados pelo firmware | Ligação externa |
| --- | --- | --- |
| SX1276, rádio LoRa | SPI: SCK **5**, MISO **19**, MOSI **27**, CS **18**; RESET **14**; DIO0 **26**; DIO1 **33** | Rádio já ligado na placa; instalar antena adequada antes de transmitir. |
| OLED SSD1306 | I²C: SDA **21**, SCL **22** | Ecrã já ligado na placa. |
| Medição da bateria | **GPIO35**, reservado pela placa | Não usar este GPIO para um eixo do ADXL335. |
| Botão RST da placa | Reset do ESP32; não é o botão de aplicação em GPIO13 | Reinicia o firmware, não substitui o botão de SOS. |

O GPIO32 apareceu no ensaio antigo do ECG, mas foi evitado no firmware modular por estar associado ao DIO2 do SX1276 no mapa consultado. Confirmar estas reservas no esquema da revisão real da placa.

## Alimentação

| Opção | Ligação proposta | Antes de ligar |
| --- | --- | --- |
| Powerbank | Saída USB da powerbank → entrada USB da LILYGO | Confirmar que a saída se mantém ativa com a corrente consumida pelo protótipo. |
| Li-Po 3,7 V / 4200 mAh | Bateria **com proteção** → conector de bateria apropriado da LILYGO | Confirmar conector, polaridade, proteção, corrente e revisão da placa. A LILYGO indica que esta versão não inclui BMS. Não ligar a célula diretamente aos pinos 3V3 ou 5V. |

Medir a tensão disponível para cada módulo nas duas opções de alimentação. A alimentação do SEN0213, do breakout GPS e do ADXL335 continua por decidir após identificar as placas físicas. O circuito integrado ADXL335 admite 1,8–3,6 V; a tensão admitida em `VIN` depende dos componentes da placa breakout. Não ligar `VIN` e `3Vo`/`3V3` simultaneamente à alimentação sem confirmar o esquema da placa.

Durante a montagem, registar fotografias/diagrama, tensões medidas, identificação de cada breakout e qualquer alteração à tabela. Confirmar ECG, ADXL335 e GPS com o rádio ativo, antes de considerar a pinagem validada. Não ligar uma pessoa aos elétrodos do ECG enquanto o circuito estiver ligado diretamente a equipamento de bancada ou a um PC sem isolamento adequado.

Referências: [pinagem e alimentação LILYGO LoRa32 V1.3](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/docs/en/t3_v13_sx1276/t3_v13_sx1276.md), [SEN0213 da DFRobot](https://wiki.dfrobot.com/sen0213/), [ficha técnica do circuito ADXL335](https://www.analog.com/media/en/technical-documentation/data-sheets/adxl335.pdf), [exemplo de breakout com VIN e 3Vo da Adafruit](https://learn.adafruit.com/adafruit-analog-accelerometer-breakouts/arduino-wiring), [configuração DIO2 da LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/examples/Factory/utilities.h) e [GPIO/ADC do ESP32](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/peripherals/gpio.html).
