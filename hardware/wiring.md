# Ligações do wearable

**Estado: por confirmar na montagem.** Não escolher pinos ou tensões por aproximação; usar o esquema da versão exata da placa ESP32/LoRa e as fichas dos módulos disponíveis.

Para a placa informada pelo grupo, **LILYGO T3 V1.3 SX1276**, a [pinagem publicada pela LILYGO](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/master/examples/OLED/SSD1306UiDemo/utilities.h) indica rádio SPI SCK=5, MISO=19, MOSI=27, CS=18, RESET=14, DIO0=26, DIO1=33 e OLED I²C SDA=21, SCL=22. Confirmar a revisão impressa na placa antes do [ensaio de rádio](../firmware/tests/ttn_dados_3_sensores/README.md); estes pinos não descrevem sensores externos.

| Componente | Interface prevista | Pinos da placa | Alimentação | Verificação |
| --- | --- | --- | --- | --- |
| DFRobot SEN0213 ECG | Sinal analógico; restantes sinais a confirmar no módulo | GPIO32 assumido no novo ensaio conjunto; confirmar na montagem | A confirmar | Sinal ECG, taxa real de amostragem e estado dos elétrodos, se o módulo disponibilizar essa indicação. O código ECG isolado usava GPIO34, já ocupado por ADXL335 Y. |
| ADXL335 | Saídas analógicas X/Y/Z | GPIO35/34/39 assumidos no sketch de teste; confirmar na montagem | A confirmar | Tensão de alimentação, referência em repouso e resposta a movimento controlado. |
| GPS NEO-M8N | UART | GPS TX → GPIO17 (RX ESP32); GPS RX → GPIO16 (TX ESP32) se necessário; confirmar na montagem | A confirmar | Dados NMEA, checksum e fix GPS. |
| Botões | Entradas digitais | A preencher | A confirmar | SOS e cancelamento. |
| Rádio LoRa | Integrado na placa | Confirmar no esquema | Integrado | Envio LoRaWAN. |

Acrescentar aqui o diagrama elétrico, a distribuição da alimentação e as alterações feitas durante a montagem. Não ligar uma pessoa aos elétrodos do ECG enquanto o circuito estiver ligado diretamente a equipamento de bancada ou a um PC sem isolamento adequado.
