# Decisões acordadas para o projeto

> **Atualização de implementação — 23-11-2026:** esta página conserva decisões e notas históricas. A interação mais recente do wearable substitui as descrições antigas do botão abaixo: três cliques consecutivos iniciam SOS manual; durante a janela de suspeita automática, manter premido por 2 s cancela a suspeita; depois de uma emergência ativada, o botão não tem efeito. O operador pede a reposição enviando `RESET_NORMAL` por FPort 4; o wearable usa Classe C durante a emergência e confirma a reposição num uplink FPort 3 tipo 5. Backend, subscrição MQTT TTN e pedido de downlink estão implementados no código, mas configuração TTN e validação física fim a fim continuam pendentes. Ver [protocolo](../../../protocol/README.md), [guia de integração](integracao.md) e [estado de validação](../../../docs/validation.md).

Este documento conserva decisões e ideias de fases anteriores. O [estado atual](../../../README.md) distingue a integração TTN implementada no backend da validação física ainda pendente do firmware e do percurso FPort 3/FPort 4. O dashboard oferece simulação e uma integração real que depende da configuração MQTT na TTN. As integrações de drone são experimentais e separadas.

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

A decisão registada nessa data previa **um botão** e pressão de 2,5 segundos para cancelar uma suspeita. Foi substituída pela atualização de 20-11-2026 acima: três cliques consecutivos para SOS manual e pressão contínua de 2 segundos durante a janela de suspeita. A decisão atual continua por validar fisicamente.

O backend representa os tipos FPort 3 descritos em [`../../../protocol/README.md`](../../../protocol/README.md), recebe uplinks por MQTT TTN e disponibiliza o pedido de downlink `RESET_NORMAL`. Continua por configurar e testar o percurso real pela TTN e placa. O backend distingue o cancelamento de suspeita (auditoria) de um SOS/alarme e só confirma a reposição quando recebe o evento tipo 5 correspondente.

Drone Tello: experiência separada em espaço controlado com destinos e percursos predefinidos. Modelo/SDK e método de posicionamento por verificar. Não assumir GPS nem suporte a Mission Pads: a documentação do fabricante associa estes a Tello EDU/SDK 2.0.

## Pendências

Confirmar montagem no corpo, pinagem e alimentação; compilar e testar amostragem, qualidade ECG, calibração do ADXL335, buzzer e botão na LILYGO; validar GPS com fix e DevNonce após reinício; configurar credenciais MQTT TTN, Classe C e API de downlink; medir airtime e falsos alarmes; testar o percurso fim a fim de `RESET_NORMAL`. A gestão completa de contas e a demonstração com Tello continuam fora da validação atual. A avaliação e execução ArduPilot SITL são experiências separadas.

## Fontes técnicas consultadas

- ADXL335, aceleração de três eixos e gama ±3 g: https://www.analog.com/en/products/adxl335.html
- SEN0213, ECG analógico e exemplo de cálculo de bpm: https://wiki.dfrobot.com/sen0213/
- Tello EDU, SDK e documentação: https://www.ryzerobotics.com/tello-edu/downloads
- Mission Pads: https://dl-cdn.ryzerobotics.com/downloads/Tello/Tello%20Mission%20Pad%20User%20Guide.pdf

## Atualização GPS — 4 de novembro de 2026

O GPS do dispositivo é a única origem de coordenadas. Sem fix, preserva-se a posição anterior como histórica; sem posição conhecida, permanece apenas o local escrito. Perda de fix não é perda de rádio e não desencadeia por si um alerta de emergência.

Incidentes guardam a posição no momento da deteção. Trabalhos terminados guardam a posição ao encerrar. O dashboard distingue origem, hora e qualidade disponível, sem afirmar localização permanente ou precisão não fornecida.

Os identificadores adicionais indicados no módulo não foram usados para inferir interfaces, pinagem ou funcionalidades. A referência da placa breakout, alimentação, UART, formato e cadência de leitura ficam por confirmar com a equipa de firmware.

## Identidade e atribuição LoRaWAN

Cada protótipo real tem um DevEUI exclusivo associado ao seu ID interno. O servidor de rede fornece a identidade no envelope do uplink e o backend aceita apenas associações registadas, através da integração autenticada. O operador pode atribuir cada dispositivo a um técnico. Alterações durante trabalhos ativos são bloqueadas. A autenticação LoRaWAN e as chaves continuam no servidor/firmware, não no dashboard. O gateway é partilhado e não identifica o técnico.

