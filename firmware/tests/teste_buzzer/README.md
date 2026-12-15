# Teste do aviso sonoro do wearable

O sketch [`teste_buzzer.ino`](teste_buzzer.ino) permite testar o aviso de suspeita, o SOS seguido de alarme periódico e o silêncio manual. O avisador selecionado para a montagem final é o **TMB12A05, eletromagnético ativo, no GPIO23**. Os comandos chegam pelo Monitor Série e acionam o [mesmo módulo de aviso sonoro](../../wearable/src/cpp/buzzer.cpp) usado pelo firmware do wearable. O módulo comanda o **GPIO23** por níveis `HIGH` e `LOW`, conforme a [configuração do wearable](../../wearable/src/headers/config.h).

## Material e ligações

- LILYGO LoRa32, computador, cabo USB de dados e fios de ligação.
- Avisador eletromagnético ativo **TMB12A05**, usado no primeiro ensaio e selecionado para a montagem final.

### Ligação do ensaio com o TMB12A05

A montagem de bancada ligou diretamente o terminal `+` ao **GPIO23** e o outro ao **GND**. Para repetir com o TMB12A05, usar alimentação dentro da gama indicada na ficha e um circuito de acionamento comandado pelo GPIO23. [Pinagem e acionamento do buzzer](../../../hardware/wiring.md#ligações-completas-dos-módulos-externos)

O TMB12A05 tem tensão nominal de **5 V** e uma gama especificada de **4 a 8 V**. A ligação direta ao GPIO23, cuja tensão nominal em nível alto é **3,3 V**, foi uma experiência fora da gama de alimentação do buzzer. O resultado aplica-se ao exemplar ensaiado. A corrente e a tensão sob carga ficaram por medir. [Ficha do TMB12A05](https://www.lcsc.com/product-detail/C781860.html) · [Ficha do ESP32](https://documentation.espressif.com/esp32_datasheet_en.html)

### Registo do ensaio comparativo descartado

No segundo ensaio de bancada foi usado um **avisador piezoelétrico**. Os padrões funcionaram, mas o volume foi muito baixo. Este ensaio é preservado como comparação histórica; esse componente foi descartado para a montagem final, que utiliza o **TMB12A05 no GPIO23**.

## Procedimento

1. Abre [`teste_buzzer.ino`](teste_buzzer.ino) no Arduino IDE a partir da pasta original do projeto. Seleciona **Tools → Board → ESP32 Dev Module** e **Tools → Port → porta da LILYGO**, depois faz **Upload**.
2. Abre o **Monitor Série a 115200 baud**. Procura a linha `Buzzer no GPIO 23.` e verifica se o avisador fica em silêncio no arranque.
3. Envia `v` e deixa a janela de suspeita terminar. Verifica o padrão intermitente e o silêncio após o fim da janela.
4. Envia `a`. Ouve a sequência `...---...` e deixa o alarme periódico decorrer até ao limite de 30 s, contado desde o início do SOS. Quando o sketch indicar `Prazo do alarme atingido (30000 ms)`, confirma que o avisador permanece em silêncio durante o ciclo seguinte.
5. Envia `a` outra vez. Durante um trecho audível, envia `s`, verifica que o som para de imediato e procura a linha `Silencio pedido pelo Monitor Serie.`

| Comando | Comportamento programado |
| --- | --- |
| `v` | Aviso intermitente com **0,5 s de som** e **1 s de silêncio**, durante uma janela de **7 s**. |
| `a` | SOS em Morse com sons de **150 ms** para os pontos e **450 ms** para os traços. Depois, ciclo de **5 s de silêncio** e **1 s de som** até perfazer **30 s** desde o comando. |
| `s` | Interrompe o aviso ou alarme e coloca o GPIO23 em nível baixo. |

## Resultados de 24 de novembro de 2026

O teste funcional em bancada foi concluído com os dois avisadores. O utilizador confirmou o funcionamento do aviso de suspeita, do SOS com alarme periódico e da paragem manual em ambos os ensaios.

| Avisador | `v` · Aviso de suspeita | `a` · SOS e alarme | `s` · Silêncio | Observação |
| --- | --- | --- | --- | --- |
| **TMB12A05** | Funcionou | Funcionou | Funcionou | Produziu som com ligação direta ao GPIO23 e GND. |
| **Piezoelétrico — ensaio histórico descartado** | Funcionou | Funcionou | Funcionou | Volume muito baixo em bancada; não selecionado para a montagem final. |

Os tempos da tabela do procedimento são os valores configurados no firmware. A confirmação foi auditiva. O corte automático aos 30 s ficou sem confirmação separada ou cronometragem registada.

Para a montagem final, o grupo escolheu o **TMB12A05, avisador eletromagnético ativo ligado ao GPIO23**, como aviso sonoro complementar. O OLED apresenta a causa e a contagem decrescente, e o LoRaWAN comunica a emergência à central. O grupo confirmou a validação funcional/física do TMB12A05 na montagem do protótipo, incluindo ligações e condições elétricas, sem acrescentar medições de corrente ou tensão sob carga. Os resultados datados acima permanecem como registo dos ensaios anteriores.
