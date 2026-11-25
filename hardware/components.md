# Lista de Componentes

Esta secção regista os componentes selecionados no diagrama do grupo. A disponibilidade, a revisão e as ligações físicas dos módulos ainda precisam de confirmação na montagem.

## Wearable Previsto

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Microcontrolador:** LILYGO LoRa V1.3 ESP32 (SX1276, 868 MHz, OLED) | 1 em uso + 1 de reserva | Processamento local, envio de dados e ecrã. Confirmar a revisão física. |
| **Sensor ECG:** DFRobot SEN0213 (analógico) | 1 | Leitura experimental do sinal ECG e estimativa de BPM, ainda por validar. |
| **Acelerómetro:** ADXL335 (analógico) | 1 | Leitura do movimento e algoritmo de possível queda implementados no firmware modular; calibração e validação física pendentes. |
| **Localização:** módulo GPS NEO-M8N | 1 | Posição quando houver fix válido; ainda não obtido nos uplinks documentados. |
| **Interface:** botão momentâneo | 1 | No estado normal, três cliques consecutivos pedem SOS manual. Durante a janela de suspeita automática, pressão contínua de 2 s cancela a suspeita. Não altera emergência ativa; o operador envia `RESET_NORMAL` pela TTN. A monitorização começa ao ligar a placa. Ligação e comportamento por validar na montagem. |
| **Aviso local:** buzzer | 1 | Aviso intermitente, SOS em Morse e silêncio após 30 s de emergência; modelo elétrico por confirmar. |
| **Alimentação:** powerbank USB ou Li-Po 3,7 V / 4200 mAh | 1 | Alternativas por ensaiar. Confirmar proteção da Li-Po, conector, polaridade e autonomia; a LoRa32 V1.3 não inclui BMS. |

## Equipamento Externo

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Gateway LoRa:** SenseCAP M2 Multi-Platform LoRaWAN Indoor Gateway | 1 | Receção LoRaWAN e encaminhamento para a *The Things Network* (TTN), confirmados em quatro uplinks de teste. |
| **Servidor Central:** Computador (PC) | 1 | Executar os serviços da central, base de dados e tratamento de dados para exibição no dashboard. |
| **Apoio de Demonstração:** Drone DJI Tello | 1 | Executar simulação de resposta a emergência (demonstração supervisionada por operador com percurso predefinido). |
