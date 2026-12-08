# Lista de Componentes

Esta secção reúne os componentes da montagem e o estado dos ensaios isolados. A alimentação e as ligações de todos os módulos em simultâneo ficam por confirmar. [Pinagem](wiring.md) · [Validação](../docs/validation.md)

## Wearable Previsto

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Microcontrolador:** LILYGO LoRa V1.3 ESP32 (SX1276, 868 MHz, OLED) | 1 em uso + 1 de reserva | Processamento local, envio de dados e ecrã. Confirmar a revisão física. |
| **Sensor ECG:** DFRobot SEN0213 (analógico) | 1 | Aquisição isolada a 200 Hz sem lacunas no excerto de 25 de novembro. Exatidão dos BPM e desempenho com rádio ativo por avaliar. |
| **Acelerómetro:** ADXL335 (analógico) | 1 | Leitura do movimento e algoritmo de possível queda implementados no firmware modular; calibração e validação física pendentes. |
| **Localização:** módulo GPS NEO-M8N | 1 | Fix isolado confirmado em 25 de novembro. Falta observá-lo num uplink do wearable com os sensores físicos. |
| **Interface:** botão momentâneo | 1 | Três cliques para SOS e pressão de 2 s para cancelar uma suspeita, confirmados em bancada a 24 de novembro. Uma emergência ativa requer reposição pelo operador. |
| **Aviso local:** piezo | 1 | Aviso intermitente e SOS em Morse confirmados em bancada. O grupo escolheu o piezo como aviso complementar. Referência, acionamento e audibilidade na caixa por confirmar. |
| **Alimentação:** powerbank USB ou Li-Po 3,7 V / 4200 mAh | 1 | Alternativas por ensaiar. Confirmar proteção da Li-Po, conector, polaridade e autonomia; a LoRa32 V1.3 não inclui BMS. |

## Equipamento Externo

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Gateway LoRa:** SenseCAP M2 Multi-Platform LoRaWAN Indoor Gateway | 1 | Comunicação bidirecional com a TTN confirmada no ensaio isolado de rádio de 24 de novembro. |
| **Servidor Central:** Computador (PC) | 1 | Executar os serviços da central, base de dados e tratamento de dados para exibição no dashboard. |
| **Apoio de demonstração:** DJI Tello / RoboMaster TT | 1 | Gateway SDK e vídeo disponíveis na central. No RoboMaster TT, o módulo ESP32 lê o GPS externo e disponibiliza a ponte UART/UDP no modo router. [Procedimento](../central/RUNBOOK-DRONE.md) |
