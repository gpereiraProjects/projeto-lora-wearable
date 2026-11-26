# Teste do GPS do wearable

O sketch [`teste_gps.ino`](teste_gps.ino) usa o [módulo GPS do wearable](../../wearable/src/cpp/gps.cpp) para ler mensagens NMEA do **u-blox NEO-M8N** e apresentar o estado no Monitor Série. O ensaio verifica a comunicação UART, a obtenção de uma posição válida (*fix*) e a correspondência dessa posição com o local real.

## Montagem

Usa a LILYGO LoRa32, o módulo GPS com a respetiva antena, três fios e um cabo USB de dados. Com a LILYGO desligada do USB e da bateria, faz as ligações abaixo. Confirma que a entrada `VCC` do breakout aceita **3,3 V**. Consulta a [pinagem do wearable](../../../hardware/wiring.md) e as [notas do NEO-M8N](../../../hardware/NEO-M8N-0-10/neo-m8n-0-10.md).

| Pino do GPS | Pino da LILYGO |
| --- | --- |
| `VCC` | `3V3` |
| `GND` | `GND` |
| `TX` ou `TXD` | `GPIO17`, entrada RX da UART2 |

Deixa `RX` e `PPS` livres. O `GPIO16` é configurado como saída TX da UART2. Para este ensaio, basta o percurso do GPS para a LILYGO. Se o módulo tiver antena externa, confirma a ligação da antena antes de alimentar o circuito.

## Procedimento

1. Liga a LILYGO por USB e abre [`teste_gps.ino`](teste_gps.ino) na pasta original do projeto. O sketch requer a biblioteca **TinyGPS++**. No Arduino IDE, seleciona o perfil da LILYGO e a porta correspondente. No ensaio foi usado `TTGO LoRa32-OLED` na porta `COM4`.
2. Mantém **Erase All Flash Before Sketch Upload → Disabled** para preservar a NVS da placa, faz **Upload** e abre o **Monitor Série a 115200 baud**. A mensagem de arranque deve indicar `GPS UART2 RX=17 TX=16 a 9600 baud. A aguardar dados NMEA.` A UART2 entre a LILYGO e o GPS usa **9600 baud, 8N1**.
3. Observa algumas linhas. O aumento de `nmea_chars` e `nmea_ok` confirma que a LILYGO recebe e valida mensagens NMEA. Enquanto o recetor procura uma posição, pode aparecer `Dados NMEA sem posicao valida`.
4. Coloca a antena num local com vista desobstruída para o céu e deixa o GPS parado durante alguns minutos. Aguarda `Posicao valida: lat=... lon=... idade=... ms` e confirma que `nmea_fix` começa a subir.
5. Compara as coordenadas com o local real num mapa e observa várias posições consecutivas. O sketch só considera válida uma posição com até **10 s** de idade. [Configuração do wearable](../../wearable/src/headers/config.h)

## Campos do Monitor Série

| Campo | Significado |
| --- | --- |
| Hora no início da linha | Hora do computador quando o Monitor Série apresentou a mensagem. |
| `entry 0x...` | Mensagem de arranque da ESP32 que indica o endereço de entrada do programa. |
| `Posicao valida` | O recetor obteve um *fix* e a posição descodificada está dentro do limite de idade do firmware. |
| `lat` e `lon` | Latitude e longitude em graus decimais. Os sinais positivo da latitude e negativo da longitude indicam norte e oeste, respetivamente. |
| `idade` | Tempo em milissegundos desde a última atualização da posição descodificada. |
| `satelites` | Número de satélites usados para calcular a posição. |
| `HDOP` | Fator sem unidade que indica o efeito da geometria dos satélites na precisão horizontal. Um valor menor indica uma geometria mais favorável. |
| `nmea_chars` | Total de caracteres processados desde o arranque do sketch. |
| `nmea_ok` | Total de mensagens NMEA com checksum válido. |
| `nmea_bad` | Total de mensagens NMEA com erro de checksum. |
| `nmea_fix` | Total de mensagens NMEA que indicam um *fix* válido. Várias mensagens podem descrever a mesma posição. |

O recetor atualiza a posição ao seu próprio ritmo e o sketch apresenta uma amostra aproximadamente a cada segundo. O intervalo entre a atualização e a apresentação pode variar. Por exemplo, observaram-se duas linhas com idades de **45 ms** e **55 ms** enquanto `nmea_fix` passou de **4** para **6**. As pequenas variações nos últimos dígitos das coordenadas são compatíveis com a variação da estimativa de posição.

## Resultados de 25 de novembro de 2026

**O teste isolado passou.** A LILYGO recebeu mensagens NMEA válidas, o GPS obteve um *fix* e o utilizador confirmou que a localização apresentada correspondia ao local real.

| Registo do Monitor Série | Resultado observado |
| --- | --- |
| **16:01:52–16:02:03**, receção sem posição | `nmea_chars` subiu de **21 003** para **24 864** e `nmea_ok` de **670** para **780**, com `nmea_bad=0`. `nmea_fix=0` e `satelites=0` indicavam que o recetor ainda não tinha uma posição. |
| **16:08:02–16:08:11**, receção com posição válida | As linhas apresentaram **8 satélites**, idades entre **45 e 131 ms** e **HDOP entre 2,0 e 2,8**. `nmea_fix` subiu de **2** para **20**. Na última linha estavam registados **5752 caracteres**, **108 mensagens com checksum válido** e **0 erros de checksum**. |
| Comparação com o local | O utilizador confirmou a correspondência com o local do ensaio. |

Excerto da última linha com posição válida, com as coordenadas omitidas:

```text
16:08:11.795 -> Posicao valida: lat=... lon=... idade=131 ms | satelites=8 | HDOP=2.8 | nmea_chars=5752 nmea_ok=108 nmea_bad=0 nmea_fix=20
```

## Diagnóstico

| Sintoma | O que verificar |
| --- | --- |
| `Sem novos dados NMEA` e `nmea_chars=0` | Alimentação do GPS, GND comum e ligação `TX` do GPS ao `GPIO17`. |
| `nmea_chars` sobe e `nmea_ok` fica a zero ou `nmea_bad` aumenta continuamente | Configuração do módulo para emitir NMEA a **9600 baud**. |
| `nmea_ok` sobe e `nmea_fix` continua a zero | Visibilidade do céu, orientação da antena e ligação da antena externa, se aplicável. |
