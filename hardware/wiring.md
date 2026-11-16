# Ligações do wearable

**Estado: proposta de ligação do firmware final, ainda por confirmar na montagem.** Usar o esquema da versão exata da placa ESP32/LoRa e as fichas dos módulos disponíveis. Os GPIO dos ensaios anteriores não comprovam funcionamento dos três sensores em conjunto.

Para a placa informada pelo grupo, **LILYGO T3 V1.3 SX1276**, a [pinagem publicada pela LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/examples/OLED/SSD1306UiDemo/utilities.h) indica rádio SPI SCK=5, MISO=19, MOSI=27, CS=18, RESET=14, DIO0=26, DIO1=33 e OLED I²C SDA=21, SCL=22. Confirmar a revisão impressa na placa antes do [ensaio de rádio](../firmware/tests/ttn_dados_3_sensores/README.md); estes pinos não descrevem sensores externos.

| Componente | Interface prevista | Pinos da placa | Alimentação | Verificação |
| --- | --- | --- | --- | --- |
| DFRobot SEN0213 ECG | Sinal analógico; restantes sinais a confirmar no módulo | **GPIO36 (ADC1)** proposto para o firmware final | A confirmar | Sinal ECG, taxa real de amostragem e estado dos elétrodos. O GPIO32 do ensaio conjunto está associado ao DIO2 do SX1276 no mapa LILYGO. |
| ADXL335 | Saídas analógicas X/Y/Z | **GPIO4 (ADC2) / GPIO34 (ADC1) / GPIO39 (ADC1)** propostos para X/Y/Z | 3,3 V propostos; medir na montagem | O GPIO35 usado para X no ensaio anterior é ADC da bateria da placa. ADC2 GPIO4 exige Wi-Fi desligado. Verificar offset/sensibilidade reais e movimento controlado. |
| GPS NEO-M8N | UART | GPS TX → GPIO17 (RX ESP32); GPS RX → GPIO16 (TX ESP32) se necessário; confirmar na montagem | A confirmar | Dados NMEA, checksum e fix GPS. |
| Botão único momentâneo | Entrada digital | **GPIO13 ↔ GND**, pull-up interno proposto | Lógica 3,3 V | Clique + pressão de 1,5 s para ativar; SOS manual no normal; pressão de 2,5 s durante a janela de 7 s para cancelar suspeita. Validar antirressalto. |
| Buzzer | Saída digital | **GPIO23** proposto | A definir pelo modelo | Testar tipo e corrente; usar transistor se a carga exceder o que o GPIO pode comandar. Não ligar carga desconhecida diretamente. |
| Alimentação | USB ou bateria | Powerbank na entrada USB; Li-Po protegida no conector adequado | USB 5 V ou Li-Po 3,7 V nominal | Confirmar polaridade, conector, proteção da célula e revisão da placa. Não ligar Li-Po diretamente a 3V3/5V. |
| Rádio LoRa | Integrado na placa | Confirmar no esquema | Integrado | Envio LoRaWAN. |

Acrescentar aqui o diagrama elétrico, a distribuição da alimentação e as alterações feitas durante a montagem. Não ligar uma pessoa aos elétrodos do ECG enquanto o circuito estiver ligado diretamente a equipamento de bancada ou a um PC sem isolamento adequado.

Referências de pinagem: [LoRa32 V1.3 SX1276 da LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/docs/en/t3_v13_sx1276/t3_v13_sx1276.md), [configuração de DIO2/ADC](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/examples/Factory/utilities.h) e [ADC/GPIO ESP32](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/peripherals/gpio.html). A LILYGO indica que esta versão não inclui BMS: usar bateria com proteção. A bateria Li-Po de 4200 mAh e a powerbank são alternativas ainda não testadas em autonomia.
