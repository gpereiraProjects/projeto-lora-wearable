# Ligações do wearable

A pinagem atual segue [`config.h`](../firmware/wearable/src/headers/config.h): botão GPIO13, avisador eletromagnético ativo **TMB12A05 no GPIO23**, GPS RX GPIO17, ECG GPIO36 e ADXL335 X/Y/Z em GPIO4/34/39. O TMB12A05 é o componente selecionado para a montagem final. A calibração medida e os ensaios físicos ML em modo sombra/ativo estão concluídos nos cenários reportados. O grupo confirmou também a validação funcional/física dos breakouts, do TMB12A05, das ligações e das condições elétricas da montagem. [Resultados](../docs/validation.md)

Para a placa informada pelo grupo, **LILYGO LoRa32/T3 V1.3 ESP32 + SX1276**, a [pinagem publicada pela LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/docs/en/t3_v13_sx1276/t3_v13_sx1276.md) identifica os GPIO do rádio e do OLED abaixo. O [ficheiro de configuração do firmware](../firmware/wearable/src/headers/config.h) é a referência para os GPIO que o programa efetivamente utiliza.

## Ligações completas dos módulos externos

As setas indicam o sentido do sinal. A alimentação marcada **3V3** sai do pino 3V3 da LILYGO; todas as massas dos módulos têm de chegar a um pino GND da LILYGO, diretamente ou por uma massa comum.

| Componente / pino do módulo | Pino da LILYGO | Notas de ligação |
| --- | --- | --- |
| **SEN0213 — VCC** | **3V3** | O SEN0213 aceita 3,3–6 V; 3,3 V está dentro do intervalo indicado pelo fabricante. |
| **SEN0213 — GND** | **GND** | Massa comum. |
| **SEN0213 — OUT/SIGNAL** | **GPIO36 (ADC1)** | Saída analógica indicada como 0–3,3 V. Não ligar a saída a 5 V. |
| **SEN0213 — cabo de elétrodos** | Conector de elétrodos do SEN0213 | Os elétrodos ligam-se ao módulo, não à LILYGO. A placa SEN0213 não tem ligação digital de deteção de elétrodos usada pelo firmware. |
| **ADXL335 — VCC / alimentação** | **3V3** | Para o circuito ADXL335 nu, a alimentação especificada é 1,8–3,6 V. Se o breakout tiver `VIN` e `3Vo`/`3V3`, ligar 3V3 apenas à entrada de alimentação identificada pelo fabricante; `3Vo` é normalmente uma saída, não uma entrada. |
| **ADXL335 — GND** | **GND** | Massa comum. |
| **ADXL335 — X / XOUT** | **GPIO4 (ADC2)** | Saída analógica do eixo X. O ADC2 não deve ser usado simultaneamente com Wi-Fi; o firmware wearable não inicia Wi-Fi. |
| **ADXL335 — Y / YOUT** | **GPIO34 (ADC1)** | Saída analógica do eixo Y; GPIO34 é apenas entrada. |
| **ADXL335 — Z / ZOUT** | **GPIO39 (ADC1)** | Saída analógica do eixo Z; GPIO39 é apenas entrada. |
| **GPS NEO-M8N — VCC** | **3V3** | O módulo NEO-M8N nu aceita 2,7–3,6 V. Num breakout, confirmar no próprio modelo que o pino `VCC` aceita 3,3 V; não aplicar 5 V sem especificação. |
| **GPS NEO-M8N — GND** | **GND** | Massa comum. |
| **GPS NEO-M8N — TX** | **GPIO17 (RX2)** | Caminho de dados usado pelo firmware; UART2, 9600 baud, 8N1. |
| **GPS NEO-M8N — RX** | **GPIO16 (TX2)** | Opcional. O firmware atual só lê dados do GPS e não precisa deste fio; deixar desligado se não forem enviar comandos de configuração. |
| **GPS — PPS / TIMEPULSE**, se existir | **Sem ligação** | Não é usado pelo firmware. |
| **Botão normalmente aberto — terminal 1** | **GPIO13** | Entrada configurada como `INPUT_PULLUP`. |
| **Botão normalmente aberto — terminal 2** | **GND** | Premido liga GPIO13 à massa; não ligar o botão a 3V3. Não tem polaridade nem alimentação própria. |
| **TMB12A05 — comando do avisador eletromagnético ativo** | **GPIO23** | Componente da montagem final. O firmware comuta `HIGH`/`LOW`; a ligação direta registada em bancada foi terminal `+` no GPIO23 e terminal `−` no GND. |
| **TMB12A05 — reprodução com estágio de acionamento** | **GPIO23** como comando e **GND comum** | Para reproduzir respeitando a alimentação especificada, usar transistor/MOSFET: GPIO23 → resistência → base/gate; emissor/source → GND; coletor/drain → terminal negativo; terminal positivo → alimentação nominal do avisador. Prever díodo de roda livre para a carga eletromagnética. Esta linha descreve a reprodução com acionamento, não uma alteração confirmada da cablagem ensaiada. |

O grupo escolheu o **TMB12A05, avisador eletromagnético ativo**, como aviso sonoro complementar da montagem final no **GPIO23**. A validação funcional/física reportada refere-se à montagem utilizada; não equivale a uma medição de corrente ou tensão sob carga. O ensaio direto a 3,3 V permanece um resultado do exemplar testado, fora da gama de alimentação de 4–8 V indicada na ficha do TMB12A05 (nominal de 5 V). [Ensaio comparativo e seleção final](../firmware/tests/teste_buzzer/README.md)

A alimentação conjunta e as condições elétricas da montagem utilizada foram validadas funcionalmente/fisicamente pelo grupo. Ao reproduzir noutra placa ou com outros módulos, verificar a capacidade da fonte e conservar massa comum. Nunca aplicar 5 V a GPIOs ou entradas ADC do ESP32. Identificar a variante exata dos breakouts antes de usar qualquer pino `VIN`, `3Vo`, `3V3`, `PPS` ou semelhante que não esteja descrito na tabela.

## Calibração e qualidade do ADC

O firmware usa os coeficientes medidos por eixo, com `CALIBRACAO_ADXL335_MEDIDA=true`. Converte mV em g mantendo gravidade e orientação física, sem clipping. A leitura ADXL335 é sequencial a 100 Hz nominais, sob mutex ADC, com atenuação `ADC_11db`. A gama **100–3200 mV, inclusive**, é uma guarda de validade: rejeita a amostra e invalida a janela ML, não filtra nem limita numericamente uma leitura para a tornar válida. A filtragem e as condições elétricas da montagem foram validadas pelo grupo; esta secção descreve a guarda digital ADC, sem atribuir novos valores aos condensadores ou à banda do filtro. [Coeficientes e evidência física](../docs/validation.md#calibração-e-contrato-adc).

## Componentes integrados na LILYGO

| Componente | GPIO usados pelo firmware | Ligação externa |
| --- | --- | --- |
| SX1276, rádio LoRa | SPI: SCK **5**, MISO **19**, MOSI **27**, CS **18**; RESET **14**; DIO0 **26**; DIO1 **33** | Rádio já ligado na placa; instalar antena adequada antes de transmitir. |
| OLED SSD1306 | I²C: SDA **21**, SCL **22** | Ecrã já ligado na placa. |
| Medição da bateria | **GPIO35**, reservado pela placa | Não usar este GPIO para um eixo do ADXL335. |
| Botão RST da placa | Reset do ESP32; não é o botão de aplicação em GPIO13 | Reinicia o firmware, não substitui o botão de SOS. |

O GPIO32 apareceu no ensaio antigo do ECG, mas foi evitado no firmware modular por estar associado ao DIO2 do SX1276 no mapa consultado. As ligações e reservas da revisão utilizada foram validadas pelo grupo; para reproduzir noutra revisão, consultar o respetivo esquema.

## Alimentação

| Opção | Ligação proposta | Antes de ligar |
| --- | --- | --- |
| Powerbank | Saída USB da powerbank → entrada USB da LILYGO | Confirmar que a saída se mantém ativa com a corrente consumida pelo protótipo. |
| Li-Po 3,7 V / 4200 mAh | Bateria **com proteção** → conector de bateria apropriado da LILYGO | Confirmar conector, polaridade, proteção, corrente e revisão da placa. A LILYGO indica que esta versão não inclui BMS. Não ligar a célula diretamente aos pinos 3V3 ou 5V. |

A montagem utilizada, incluindo os breakouts, ligações e condições elétricas da alimentação, foi validada funcionalmente/fisicamente pelo grupo. A única medição ainda em aberto é o consumo e a duração contínua para determinar a autonomia real em bateria. O circuito integrado ADXL335 admite 1,8-3,6 V; a tensão admitida em `VIN` depende dos componentes da placa breakout. Não ligar `VIN` e `3Vo`/`3V3` simultaneamente à alimentação sem confirmar o esquema da placa.

Durante a montagem, registar fotografias/diagrama, tensões medidas, identificação de cada breakout e qualquer alteração à tabela. O grupo confirmou os ensaios funcionais/físicos conjuntos da montagem, com leitura ECG/BPM e percurso integrado de rádio/GPS. Não ligar uma pessoa aos elétrodos do ECG enquanto o circuito estiver ligado diretamente a equipamento de bancada ou a um PC sem isolamento adequado.

Referências: [pinagem e alimentação LILYGO LoRa32 V1.3](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/docs/en/t3_v13_sx1276/t3_v13_sx1276.md), [SEN0213 da DFRobot](https://wiki.dfrobot.com/sen0213/), [ficha técnica do circuito ADXL335](https://www.analog.com/media/en/technical-documentation/data-sheets/adxl335.pdf), [exemplo de breakout com VIN e 3Vo da Adafruit](https://learn.adafruit.com/adafruit-analog-accelerometer-breakouts/arduino-wiring), [configuração DIO2 da LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/examples/Factory/utilities.h) e [GPIO/ADC do ESP32](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/peripherals/gpio.html).
