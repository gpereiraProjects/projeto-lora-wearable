# Lista de Componentes

Esta secção regista os componentes selecionados no diagrama do grupo. A disponibilidade, a revisão e as ligações físicas dos módulos ainda precisam de confirmação na montagem.

## Wearable Previsto

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Microcontrolador:** LILYGO LoRa V1.3 ESP32 (SX1276, 868 MHz, OLED) | 1 em uso + 1 de reserva | Processamento local, envio de dados e ecrã. Confirmar a revisão física. |
| **Sensor ECG:** DFRobot SEN0213 (analógico) | 1 | Leitura experimental do sinal ECG e estimativa de BPM, ainda por validar. |
| **Acelerómetro:** ADXL335 (analógico) | 1 | Leitura do movimento; deteção de quedas ainda por implementar e validar. |
| **Localização:** módulo GPS NEO-M8N | 1 | Posição quando houver fix válido; ainda não obtido nos uplinks documentados. |
| **Interface:** Botão SOS e botão «Estou bem» | 2 | Interação manual para pedir ajuda ou confirmar estado de segurança. |
| **Alimentação:** Bateria, circuito de proteção e módulo de carregamento | - | *Especificações e modelo exato a definir.* |

## Equipamento Externo

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Gateway LoRa:** SenseCAP M2 Multi-Platform LoRaWAN Indoor Gateway | 1 | Receção LoRaWAN e encaminhamento para a *The Things Network* (TTN), confirmados em quatro uplinks de teste. |
| **Servidor Central:** Computador (PC) | 1 | Executar os serviços da central, base de dados e tratamento de dados para exibição no dashboard. |
| **Apoio de Demonstração:** Drone DJI Tello | 1 | Executar simulação de resposta a emergência (demonstração supervisionada por operador com percurso predefinido). |
