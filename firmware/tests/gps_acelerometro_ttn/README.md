# Ensaio LoRaWAN com GPS e acelerómetro

O sketch [`lorawan_gps_acele.ino`](lorawan_gps_acele.ino) usa a LILYGO T3 V1.3 SX1276 em EU868 e credenciais OTAA de um end device registado na TTN. Quatro uplinks de versões anteriores chegaram à TTN em 2026-11-04; esta revisão ainda não foi compilada nem testada na placa e as leituras dos sensores não foram validadas. A pasta atual chama-se `gps_acelerometro_ttn`, mas o ficheiro principal continua a chamar-se `lorawan_gps_acele.ino`. Para compilar no Arduino IDE, isolar este sketch numa pasta com o mesmo nome do ficheiro principal; o outro ficheiro `GPSACC.ino` não deve ser compilado juntamente com ele.

## Antes de carregar

- O modelo confirmado pelo grupo é **ADXL335 analógico**. Confirmar as ligações X/Y/Z às GPIO35, GPIO34 e GPIO39 e a tensão de alimentação. O sketch calcula picos de variação em `mg` relativamente à posição em repouso durante a calibração inicial de três segundos. A constante de 330 mV/g é uma aproximação típica **se o ADXL335 estiver alimentado a 3,3 V**; a sensibilidade do componente varia com a alimentação. Estes valores não são aceleração absoluta nem uma deteção validada de queda.
- O modelo GPS confirmado é **u-blox NEO-M8N-0-10**. Confirmar a ligação UART: **GPS TX → ESP32 GPIO17 (RX)**; **GPS RX → ESP32 GPIO16 (TX)**, se a segunda ligação for necessária. O sketch usa 9600 baud, valor padrão UART indicado pela u-blox para a família M8; um módulo reconfigurado pode usar outro valor. Verificar também alimentação e níveis elétricos com a ficha do módulo utilizado.
- Usar antena 868 MHz; confirmar as restantes ligações e a revisão da placa antes de alimentar.
- `credentials.h` deve conter o JoinEUI, DevEUI e AppKey do mesmo end device registado na TTN. O ficheiro é ignorado pelo Git; não partilhar as chaves.
- Os eventos anteriores da TTN mostraram `DevNonce has already been used`. Esta versão guarda os nonces na memória persistente do ESP32 após **cada tentativa OTAA** e restaura-os no arranque. No primeiro arranque cria o espaço `lorawan` na NVS, se ainda não existir. Não apagar a NVS/flash durante os ensaios; apagar a aplicação da placa ou carregar um firmware que não guarde nonces pode voltar a causar rejeições.

## Recuperar o end device de teste existente

O firmware anterior já reutilizou DevNonces e a TTN registou esses valores. A consola deste end device oferece uma recuperação pontual:

1. Em **End device → General settings → Join settings**, deixar **Resets join nonces** desativado e carregar em **Save changes**.
2. Premir **Reset used DevNonces** uma única vez e confirmar a operação, se a consola pedir confirmação. Isto limpa o histórico usado pela TTN para este end device; não altera o DevEUI nem a AppKey.
3. Carregar esta versão com persistência e abrir o Monitor Série a 115200. No primeiro arranque sem valores guardados pode aparecer `Sem DevNonce guardado`; nos seguintes deve aparecer `DevNonce anterior restaurado`.
4. Confirmar em Live data um novo *join* aceite e um uplink de dados. Evitar voltar a apagar a NVS/flash do ESP32.

O reset do histórico é uma operação de recuperação para este ensaio e reduz temporariamente a proteção contra repetição de pedidos antigos. É preferível a deixar **Resets join nonces** permanentemente ativado. Para a versão final, usar credenciais próprias e manter a persistência dos nonces na flash.

## Comportamento do ensaio

O sketch faz até **três tentativas OTAA**, separadas por dois minutos. Depois de entrar na rede, aguarda até **três minutos por um fix GPS** antes do primeiro uplink. Se o GPS não obtiver posição nesse prazo, envia um pacote de diagnóstico com o indicador GPS inválido. Faz no máximo **três tentativas de uplink por arranque**, separadas por 10 minutos. O intervalo e a contagem reiniciam se a placa reiniciar; evitar reinícios repetidos no mesmo dia. A porta LoRaWAN é 1. O payload tem **20 bytes** em big-endian:

| Bytes | Conteúdo |
| --- | --- |
| 0–3 | Latitude `int32`, graus × 1 000 000; zero sem fix válido |
| 4–7 | Longitude `int32`, graus × 1 000 000; zero sem fix válido |
| 8–9 | Altitude `int16`, metros × 10; zero se inválida |
| 10–11 | Velocidade `int16`, km/h × 100; zero se inválida |
| 12 | Número de satélites reportado, ou zero |
| 13–14, 15–16, 17–18 | Picos de variação X, Y e Z em `mg`, `int16` com sinal, relativamente à calibração inicial |
| 19 | Flags: bit 0 = fix GPS válido, bit 1 = altitude válida, bit 2 = velocidade válida, bit 3 = alerta de movimento brusco, bit 4 = formato v1 (picos dos bytes 13–18 em mg) |

O envio sem fix GPS serve para diagnosticar o rádio e o sensor analógico. Coordenadas zero com bit 0 desligado **não** representam a posição `(0, 0)`. No Monitor Série a 115200, depois do join, a linha `GPS: chars=... frases_com_fix=... checksum_err=... fix_recente=... idade_ms=... sat=...` aparece aproximadamente a cada cinco segundos, mesmo depois de obter fix. `chars` conta caracteres recebidos pela biblioteca, `frases_com_fix` conta frases que indicam fix e `checksum_err` assinala frases corrompidas. `idade_ms` vale zero quando ainda não há localização válida; só deve ser interpretada com `fix_recente` ou com as restantes informações do ensaio. Estes contadores não identificam, por si só, a causa física de um problema.

Depois da calibração, `Referencia ACC mV` mostra a média inicial de cada eixo. Antes de cada tentativa de uplink, a linha `ACC` mostra essa referência, a leitura analógica mais recente em mV, os picos de variação em mg calculados para a janela e o indicador de alerta. Os picos dependem da constante aproximada de 330 mV/g e **não estão validados** sem medir a alimentação, conferir as ligações e ensaiar o sensor. A linha é diagnóstico local; não altera os 20 bytes transmitidos.

## Próximo ensaio na placa

1. Anotar a revisão impressa na placa, a alimentação medida do GPS e do ADXL335, e as ligações reais. Confirmar massa comum, GPS TX → GPIO17 e X/Y/Z → GPIO35/34/39 antes de interpretar leituras.
2. Compilar para a placa ESP32 selecionada, anotar as versões da plataforma e das bibliotecas, carregar o sketch e guardar o resultado da compilação e do upload. Abrir o Monitor Série a 115200 sem apagar a NVS.
3. Durante os três minutos iniciais após o join, registar várias linhas `GPS`. Se `chars` não crescer, investigar alimentação, UART, pinagem e baud. Se crescer mas `frases_com_fix` ficar a zero, testar o GPS em condições adequadas de receção. Se `checksum_err` crescer, verificar integridade do sinal e baud. Só considerar coordenadas comprovadas quando `fix_recente=1`, a posição for plausível e o bit GPS do uplink correspondente estiver ativo.
4. Manter a placa imóvel durante os três segundos de calibração. Guardar `Referencia ACC mV` e linhas `ACC` em repouso e durante movimentos controlados; comparar com a tensão de alimentação medida e com os bytes 13–18 descodificados do mesmo uplink. Não atribuir unidades ao quarto uplink histórico até identificar o firmware que o gerou.
5. Após um join e um uplink confirmados, reiniciar a placa **sem limpar a NVS nem fazer reset dos DevNonces na TTN**. Registar `DevNonce anterior restaurado`, o resultado do novo join e os eventos TTN. Isto testa a persistência; um join aceite isolado não prova que os nonces foram guardados corretamente.

Para ver campos legíveis na TTN, copiar [`ttn_payload_formatter.js`](ttn_payload_formatter.js) para **Application → Payload formatters → Uplink → Custom Javascript** e guardar. O descodificador trata coordenadas e campos opcionais inválidos como `null`. O sketch atual marca o bit 4 e o descodificador só atribui `mg` e interpreta o alerta quando esse bit está presente. Pacotes antigos sem marca recebem `payload_format: "legacy_unversioned"` e valores `null` nos campos do acelerómetro; consultar o registo do firmware para os interpretar. Os três primeiros uplinks históricos foram interpretados em mV. A versão do quarto continua por confirmar.

## Uplinks observados com a versão anterior

Em 2026-11-04 às 17:52:09 UTC, a aplicação `grupo4-pratica2` recebeu um uplink do end device `lilygo-teste` através do gateway `sensecap-m2-sistemas-embebidos`, na porta 1. O payload Base64 `AAAAAAAAAAAAAAAAAAaIBa4GhwA=` contém 20 bytes. Pelo formato inicial documentado: GPS sem fix válido (latitude, longitude, altitude, velocidade e satélites a zero; flags a zero); leituras analógicas X = 1672 mV, Y = 1454 mV, Z = 1671 mV. O RSSI foi -101 dBm e o SNR 12,5 dB. Isto confirma o transporte dos dados, mas não confirma ainda a calibração ou o modelo do acelerómetro nem uma posição GPS real.

Às 17:59:40 UTC chegou outro uplink na porta 1, com payload Base64 `AAAAAAAAAAAAAAAAAAdVBaUFlgA=` (20 bytes): GPS sem fix válido, X = 1877 mV, Y = 1445 mV, Z = 1430 mV; RSSI -106 dBm e SNR 9,75 dB. O `DevAddr` mudou de `260B7444` para `260BF2F4`, o que indica uma sessão LoRaWAN diferente; sem os eventos de join ou o Monitor Série desse intervalo não é possível afirmar a causa da mudança. Dois uplinks com valores analógicos diferentes confirmam receção de medições variáveis, mas ainda não validam o GPS nem a conversão das tensões para aceleração física.

Às 18:00:43 UTC, outro uplink na porta 1 transportou `AAAAAAAAAAAAAAAAAAd0BPQGhgA=`: GPS sem fix válido, X = 1908 mV, Y = 1268 mV, Z = 1670 mV; RSSI -101 dBm e SNR 11,75 dB. O `DevAddr` mudou novamente para `260BFACC`. Estes três pacotes comprovam a configuração LoRaWAN do end device e gateway, mas não uma posição GPS válida.

## Quarto uplink observado

Às 18:17:58 UTC foi recebido `AAAAAAAAAAAAAAAAAACM/l0BYQA=` na porta 1 (`f_cnt` 1, `DevAddr` `260B08CA`, RSSI -99 dBm, SNR 12 dB). São 20 bytes com GPS inválido e flags a zero. Interpretando os bytes 13–18 **pelo formato inicial de tensões sem sinal**, os resultados são X = 140 mV, Y = 65 117 mV e Z = 353 mV. O valor Y é incompatível com uma leitura analógica válida do ESP32/ADXL335 e, portanto, este payload não valida essa medição. A mesma sequência de bytes, interpretada pelo formato posterior de picos com sinal, daria X = +140 mg, Y = -419 mg, Z = +353 mg. É necessário confirmar qual sketch foi carregado para atribuir unidades aos bytes; o JSON LoRaWAN não transporta a versão do formato. O GPS continua por validar; consultar os contadores NMEA do Monitor Série para saber se o módulo transmite dados ao ESP32.

## Limites TTN Sandbox

A política comunitária indica **30 segundos de airtime de uplink por dispositivo em 24 horas** e **10 downlinks por dispositivo em 24 horas**. São limites de tempo de rádio e de respostas da rede, não de tamanho fixo de ficheiro nem de quantidade fixa de mensagens. O airtime depende do tamanho do payload e do spreading factor. Para 20 bytes, SF9/BW125 corresponde aproximadamente a **0,247 s por uplink** (incluindo 13 bytes de overhead LoRaWAN), pelo que um envio a cada 10 minutos durante 24 horas daria cerca de **35,5 s** e excederia o limite. O ensaio termina após três tentativas por arranque; para uso contínuo, calcular o intervalo com os parâmetros reais observados na TTN e manter margem para variação de SF, comandos MAC e novas entradas OTAA. O limite regulamentar de duty cycle em EU868 é separado da política TTN.

- [Política e calculadora oficial de airtime da TTN](https://www.thethingsnetwork.org/airtime-calculator)
- [Payload formatter da TTN](https://www.thethingsindustries.com/docs/integrations/payload-formatters/javascript/uplink/)
- [Exemplo oficial de persistência LoRaWAN/ESP32 da RadioLib](https://github.com/radiolib-org/radiolib-persistence/tree/main/examples/LoRaWAN_ESP32)
- [Ficha técnica ADXL335, Analog Devices](https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL335.pdf)
- [Manual u-blox 8/M8, configuração UART](https://content.u-blox.com/sites/default/files/products/documents/u-blox8-M8_ReceiverDescrProtSpec_UBX-13003221.pdf)
- [Exemplo TinyGPSPlus com contadores de receção e checksum](https://github.com/mikalhart/TinyGPSPlus/blob/master/examples/FullExample/FullExample.ino)
