# Decisões acordadas para o projeto

Esta página regista as decisões da idealização do projeto. Na implementação atual, três cliques consecutivos iniciam SOS manual. Uma pressão contínua de 2 s iniciada na janela de 7 s cancela uma suspeita automática. O operador repõe o wearable em emergência por `RESET_NORMAL` e a confirmação chega à central por MQTT em FPort 3 tipo 5. Os ensaios de 24 e 25 de novembro confirmaram separadamente o botão, o buzzer, o rádio e a aquisição GPS/ECG. [Requisitos atuais](../../../docs/requirements.md) · [Validação](../../../docs/validation.md)

## Objetivo e utilizadores

Acompanhar técnicos isolados em instalações/manutenção, postes e outros trabalhos de campo. O técnico usa o telemóvel para registar a tarefa e um dispositivo no corpo para sensores, SOS e confirmação. O operador acompanha toda a equipa e cada trabalho identifica também o responsável.

O próprio técnico inicia o trabalho. Indica tarefa, local, duração e responsável escolhido de uma lista. Conta individual e dispositivo atribuído previamente. Pode mudar de tarefa com registo no histórico.

## Tarefas

Trabalho em altura, instalação/manutenção ao nível do solo, espaço confinado e deslocação. Regras explícitas por perfil; movimentos intensos esperados não implicam por si uma emergência. Não existe adaptação automática dos limites nesta fase.

A combinação movimento/impacto e imobilidade será validada com dados reais. O simulador gera o evento de possível queda. A posição do dispositivo continua por definir, por isso não há algoritmo de queda calibrado para uma montagem específica.

## Resposta a incidentes

Na idealização inicial, uma possível queda seria visível imediatamente no escritório enquanto se pedia confirmação ao técnico; ausência de resposta escalaria. O SOS seria imediato. Essa descrição antecede a decisão de usar um botão único e a janela local de 7 s antes do alarme automático. O firmware atual usa buzzer e OLED; LED não integra este contrato.

Uma resposta passa a “Técnico respondeu — aguarda avaliação”, mantendo o incidente aberto. Uma emergência já escalada mantém a prioridade e regista a resposta. O operador assume e encerra com o resultado documentado.

Imobilidade combina contexto da tarefa e eventos suspeitos. Tempo previsto ultrapassado exige terminar ou prolongar; sem resposta, escalada. Perda de comunicação gera aviso próprio de perda de acompanhamento.

Dashboard com alertas visuais e som ativado pelo operador. Email/SMS para fase posterior.

## Localização e sincronização

Local escrito no início e posição GPS do dispositivo com data e precisão quando fornecida. GPS e transmissão têm estados separados; a última posição não equivale a posição atual. Atualização de 4 de novembro de 2026: o dispositivo corporal inclui GPS identificado pelo grupo como u-blox NEO-M8N-0-10. A localização do telemóvel foi removida por decisão do grupo.

Alterações móveis pendentes são enviadas após reconexão, preservando identificadores para evitar duplicações e detetando conflitos. A LoRaWAN pode continuar a funcionar mesmo sem rede móvel.

## Demonstração e hardware

Um dispositivo real e restantes simulados, com falhas simultâneas. LILYGO LoRa v1.3 ESP32/SX1276 868 MHz/OLED, SEN0213, ADXL335, GPS u-blox NEO-M8N-0-10, buzzer e um botão momentâneo.

## Atualização histórica da interação do wearable - 12 de novembro de 2026

A decisão registada nessa data previa **um botão** e pressão de 2,5 segundos para cancelar uma suspeita. Os tempos da implementação atual estão no início da página. O teste isolado de 24 de novembro confirmou o SOS por três cliques e o cancelamento após 2 s. [Resultados do botão](../../../firmware/tests/teste_botao/README.md#resultados-de-24-de-novembro-de-2026)

O backend recebe os cinco tipos FPort 3 por MQTT e mantém os cancelamentos em auditoria. O ensaio de rádio já confirmou o tipo 5 na TTN. Falta observar a confirmação na central para um pedido submetido pelo operador no dashboard. [Protocolo](../../../protocol/README.md) · [Integração](integracao.md)

Drone Tello: a proposta inicial considerava destinos e percursos predefinidos em espaço controlado. O código atual fornece um diagnóstico de comunicação e vídeo no solo. Modelo, modos de rede e método de posicionamento para a demonstração permanecem por validar. [Ensaio Tello](tello-ground-test.md)

## Pendências

Confirmar a montagem integrada, calibrar ADXL335 e ECG, registar fix num uplink do wearable com sensores físicos e verificar DevNonce em reinícios sucessivos. O ensaio integrado deve medir o tempo no ar e verificar a ingestão MQTT e a confirmação de `RESET_NORMAL` no dashboard. A gestão completa de contas e a demonstração de voo com o Tello continuam pendentes.

## Fontes técnicas consultadas

- ADXL335, aceleração de três eixos e gama ±3 g: https://www.analog.com/en/products/adxl335.html
- SEN0213, ECG analógico e exemplo de cálculo de bpm: https://wiki.dfrobot.com/sen0213/
- Tello EDU, SDK e documentação: https://www.ryzerobotics.com/tello-edu/downloads
- Mission Pads: https://dl-cdn.ryzerobotics.com/downloads/Tello/Tello%20Mission%20Pad%20User%20Guide.pdf

## Atualização GPS — 4 de novembro de 2026

O GPS do dispositivo é a única origem de coordenadas. Sem fix, preserva-se a posição anterior como histórica; sem posição conhecida, permanece apenas o local escrito. Perda de fix não é perda de rádio e não desencadeia por si um alerta de emergência.

Incidentes guardam a posição no momento da deteção. Trabalhos terminados guardam a posição ao encerrar. O dashboard distingue origem, hora e qualidade disponível, sem afirmar localização permanente ou precisão não fornecida.

A pinagem do wearable define UART2 a 9600 baud com o TX do GPS ligado ao GPIO17. O ensaio isolado de 25 de novembro confirmou NMEA e fix. [Pinagem](../../../hardware/wiring.md) · [Resultados GPS](../../../firmware/tests/teste_gps/README.md#resultados-de-25-de-novembro-de-2026)

## Identidade e atribuição LoRaWAN

Cada protótipo real tem um DevEUI exclusivo associado ao seu ID interno. O servidor de rede fornece a identidade no envelope do uplink e o backend aceita apenas associações registadas, através da integração autenticada. O operador pode atribuir cada dispositivo a um técnico. Alterações durante trabalhos ativos são bloqueadas. A autenticação LoRaWAN e as chaves continuam no servidor/firmware, não no dashboard. O gateway é partilhado e não identifica o técnico.

