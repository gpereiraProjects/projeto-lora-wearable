# NEO-M8N-0-10 — resumo técnico

O **NEO-M8N** da u-blox é um recetor GNSS (sistema global de navegação por satélite) baseado na geração M8. Calcula posição, velocidade e hora a partir dos sinais de satélite. Não é um acelerómetro nem mede movimento diretamente.

## Valores e características principais

| Parâmetro                    | Valor/característica                                                                  |
| ---                          | ---                                                                                   |
| Constelações                 | GPS/QZSS, GLONASS, Galileo e BeiDou; combinações simultâneas dependem da configuração |
| Canais de receção            | 72 canais                                                                             |
| Precisão horizontal autónoma | Cerca de 2,5 m CEP, em condições adequadas                                            |
| Taxa de atualização          | Até 10 Hz                                                                             |
| Sensibilidade de seguimento  | Até cerca de −167 dBm                                                                 |
| Alimentação do módulo        | 2,7–3,6 V                                                                             |
| Consumo                      | Da ordem de algumas dezenas de mA; varia com constelações, antena e configuração      |
| Interfaces do módulo         | UART, USB, SPI e DDC (compatível com I²C); a placa breakout pode expor apenas algumas |
| Antena                       | Antena GNSS externa de 50 Ω; confirmar tipo e alimentação suportados pela placa       |

Os valores de precisão e sensibilidade são especificações do recetor sob condições de ensaio. A precisão real depende da antena, da visibilidade do céu, de interferência e de obstruções. O tempo para obter a primeira posição também varia: pode demorar dezenas de segundos após arranque a frio e ser menor quando há dados válidos guardados e boa receção.

## Ligações e utilização

- Ligar a alimentação e os sinais de comunicação segundo a documentação da **placa específica**. Não assumir que um breakout aceita 5 V: algumas placas incluem regulador e conversão de nível, outras não.
- Pela UART, o módulo pode emitir mensagens NMEA e aceitar configuração u-blox UBX. Confirmar a velocidade série e o formato configurados no módulo.
- Colocar a antena com vista desobstruída para o céu. A receção pode ser fraca ou inexistente dentro de edifícios, entre estruturas densas ou junto de fontes de interferência.
- A saída GNSS é uma estimativa de localização, não uma medição garantida. Validar precisão e disponibilidade no local de utilização antes de a usar para alertas ou decisões de segurança.

## Enquadramento neste projeto

No wearable, o TX do GPS liga ao GPIO17 da LILYGO e envia NMEA pela UART2 a 9600 baud. O teste isolado de 25 de novembro obteve fix com 8 satélites e posição compatível com o local de ensaio. A validade do fix e os timestamps são tratados pelo código e testes atuais; o grupo confirmou também a validação do uplink com fix GPS no percurso integrado do firmware principal. [Pinagem](../wiring.md) · [Resultados GPS](../../firmware/tests/teste_gps/README.md#resultados-de-25-de-novembro-de-2026)

Para especificações elétricas completas, consultar a [ficha técnica da série NEO-M8 da u-blox](https://content.u-blox.com/sites/default/files/NEO-M8-FW3_DataSheet_UBX-15031086.pdf).
