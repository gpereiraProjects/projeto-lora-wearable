# Ensaio LoRaWAN com GPS, ADXL335 e SEN0213

> Guia do ensaio legado FPort 2 e formatos históricos FPort 1. O firmware principal usa FPort 3, calibração medida e V2.1a; consultar [wearable atual](../../wearable/README.md) e [validação consolidada](../../../docs/validation.md). As verificações físicas deste sketch específico não se confundem com os ensaios ML atuais.

Este sketch histórico combina a leitura ECG fornecida pelo grupo com o [teste GPS/ADXL335](../gps_acelerometro_ttn/README.md) e usa FPort 2. A tentativa de compilação registada em 9 de novembro parou porque nessa instalação faltava a plataforma `esp32:esp32`. O sketch usa a API antiga de nonces da RadioLib. Para o reproduzir no Arduino IDE, fazer coincidir o nome da pasta com [`teste_tres_sensores_ttn.ino`](teste_tres_sensores_ttn.ino). Para a pinagem, o protocolo FPort 3 e a RadioLib 8 atuais, usar o [firmware modular](../../wearable/README.md).

## Ligações assumidas para o ensaio

| Módulo | Ligação no sketch | Estado |
| --- | --- | --- |
| GPS NEO-M8N | TX do GPS → GPIO17 (RX2 da LILYGO); RX do GPS → GPIO16 (TX2), se necessário; UART 9600 | Confirmar fios, alimentação, níveis e baud no protótipo. |
| ADXL335 | X → GPIO35; Y → GPIO34; Z → GPIO39 | Confirmar fios, massa comum e tensão de alimentação. A sensibilidade usada é uma aproximação de 330 mV/g a 3,3 V. |
| DFRobot SEN0213 | Saída analógica → **GPIO32** (ADC1) | Confirmar no módulo a saída, a tensão de alimentação e os níveis. O código ECG isolado usava GPIO34, ocupado pelo eixo Y do ADXL335 neste ensaio. GPIO32 também está associado ao DIO2 do rádio no mapa da LILYGO; ver [pinagem atual](../../../hardware/wiring.md). |
| OLED integrado | SDA → GPIO21; SCL → GPIO22 | Pinagem assumida da LILYGO V1.3. |
| SX1276 integrado | SPI e controlo conforme o sketch | Confirmar a revisão física da placa e usar antena EU868. |

Não ligar uma pessoa aos elétrodos do ECG com a placa ligada diretamente a um PC ou equipamento de bancada sem isolamento adequado. Não usar este ensaio para diagnóstico médico. O filtro e os critérios de qualidade do ECG são experimentais e não comprovam, por si, um traçado ECG real ou um BPM correto.

O ficheiro `credentials.h` deve ficar localmente na pasta de compilação, com o JoinEUI, DevEUI e AppKey de um dispositivo de teste reservado. Este sketch guarda os nonces no formato antigo e não deve ser alternado com RadioLib 8 na mesma identidade TTN. [Persistência OTAA do wearable atual](../../wearable/README.md#rede-airtime-e-persistencia)

## Funcionamento esperado do código

- Após calibrar o ADXL335 durante três segundos em repouso, tenta o join OTAA até três vezes, com intervalo de dois minutos. Aguarda até três minutos por fix GPS antes do primeiro uplink. Limita o ensaio a três tentativas de uplink por arranque, espaçadas por dez minutos.
- Tem como alvo **200 amostras/s** de ECG no `loop`, seguindo o filtro, limiar adaptativo, intervalo entre picos e média móvel de cinco valores do código fornecido. Exige janelas de amostragem e dois segundos de estabilidade antes de aceitar o sinal. Só envia BPM quando há sinal aceite e um pico recente. A taxa efetiva depende do tempo gasto nas outras operações e precisa de medição na placa. A leitura ADC bruta é diagnóstico do pino, não tensão nem medida clínica.
- As operações LoRaWAN bloqueiam a amostragem. Quando a lacuna entre amostras excede 20 ms, o sketch descarta a qualidade e o BPM anteriores e volta a esperar um sinal estável. O Monitor Série mostra `ECG: ... amostras_ultimo_segundo=... lacunas=...` para verificar a taxa real e essas interrupções.
- O cálculo de picos do ADXL335 é relativo à posição de calibração. O limiar de movimento brusco não é deteção validada de queda.

## Payload de teste

São **24 bytes**, big-endian, em **FPort 2**. A porta e o bit 5 do byte 19 identificam este formato, distinto dos pacotes antigos de 20 bytes em FPort 1.

| Bytes | Campo |
| --- | --- |
| 0–3, 4–7 | Latitude e longitude `int32`, graus × 1 000 000; zero quando GPS inválido. |
| 8–9 | Altitude `int16`, metros × 10; zero quando inválida. |
| 10–11 | Velocidade `int16`, km/h × 100; zero quando inválida. |
| 12 | Satélites reportados, ou zero. |
| 13–18 | Picos X/Y/Z do ADXL335, `int16` com sinal em mg aproximados, relativos à calibração. |
| 19 | Flags: bit 0 GPS válido, bit 1 altitude válida, bit 2 velocidade válida, bit 3 alerta de movimento, **bit 5 formato v2**. |
| 20–21 | Amostra ADC bruta do ECG, `uint16` (0–4095); zero quando a amostra não é recente. |
| 22 | Média de BPM experimental, `uint8`; zero quando inválida. |
| 23 | Flags ECG: bit 0 amostra recente, bit 1 qualidade preliminar aceite, bit 2 BPM válido. |

Copiar [`ttn_payload_formatter.js`](ttn_payload_formatter.js) para o descodificador *Uplink / Custom Javascript* da aplicação TTN. Ele aceita o formato novo em FPort 2 e também os formatos históricos em FPort 1. Os campos GPS e ECG inválidos ficam `null` no resultado; o ADXL335 não tem um indicador próprio de validade neste payload e exige verificação física. Pacotes históricos sem marca de formato continuam sem unidade atribuída ao acelerómetro; a versão do quarto uplink antigo não foi identificada; não lhe atribuir unidades por inferência.

## Verificação na placa e na TTN

1. Confirmar a pinagem e as tensões medidas dos três módulos e a massa comum. Compilar para a revisão real da LILYGO; anotar versões da plataforma e bibliotecas. Não apagar a NVS ao carregar.
2. No Monitor Série a 115200, guardar as linhas `GPS`, `Referencia ACC mV`, `ACC` e `ECG`. Confirmar que os caracteres NMEA crescem, que o ECG recebe cerca de 200 amostras por segundo fora de transmissões e que `lacunas` reflete interrupções. Comparar o BPM com uma referência independente antes de o considerar plausível.
3. Na TTN, confirmar **FPort 2**, **24 bytes** e o marcador v2. Comparar ADC/BPM/flags com o Monitor Série imediatamente antes do envio; confirmar que BPM inválido é descodificado como `null`. Verificar fix GPS e leituras do ADXL335 separadamente; não inferir validação dos três sensores a partir da mera receção do uplink.
4. Reiniciar sem apagar a NVS nem fazer reset dos DevNonces na TTN. Guardar o resultado do novo join e o evento correspondente.

Registar resultados observados em [`../../../docs/validation.md`](../../../docs/validation.md). Este payload pertence apenas ao ensaio conjunto histórico. O [contrato FPort 3 do wearable](../../../protocol/README.md) já está definido e implementado no código modular, ainda sem validação na placa.
