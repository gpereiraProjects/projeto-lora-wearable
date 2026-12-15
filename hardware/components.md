# Lista de Componentes

Esta secção reúne a montagem usada pelo firmware e a evidência disponível: ensaios isolados, calibração ADXL335 medida e ensaios físicos V2.1a reportados em modo sombra e ativo. O grupo confirmou a validação funcional/física dos breakouts, do avisador eletromagnético ativo TMB12A05, das ligações e das condições elétricas da montagem utilizada. [Pinagem](wiring.md) · [Validação](../docs/validation.md)

## Wearable implementado

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Microcontrolador:** LILYGO LoRa V1.3 ESP32 (SX1276, 868 MHz, OLED) | 1 em uso + 1 de reserva | Processamento local, envio de dados e ecrã; placa e ligações validadas pelo grupo na montagem do protótipo. |
| **Sensor ECG:** DFRobot SEN0213 (analógico) | 1 | Aquisição isolada a 200 Hz sem lacunas no excerto de 25 de novembro. Leitura ECG/BPM em operação validada funcionalmente pelo grupo, sem atribuição de novas margens quantitativas de erro. |
| **Acelerómetro:** ADXL335 (analógico) | 1 | Calibração em seis orientações instalada; V2.1a ativo com 18 features, limiar 0,50 e duas janelas. Repouso, movimentos e queda ensaiados na placa conforme relato do grupo. |
| **Localização:** módulo GPS NEO-M8N | 1 | Fix isolado confirmado em 25 de novembro. O grupo validou também o uplink com fix GPS no percurso integrado do wearable. |
| **Interface:** botão momentâneo | 1 | Três cliques para SOS e pressão de 2 s para cancelar uma suspeita, confirmados em bancada a 24 de novembro. Uma emergência ativa requer reposição pelo operador. |
| **Aviso local:** TMB12A05, eletromagnético ativo | 1 | Componente selecionado para a montagem final, comandado pelo **GPIO23**. Aviso intermitente e SOS em Morse confirmados em bancada; montagem e ligações validadas funcionalmente/fisicamente pelo grupo. [Ensaio comparativo e seleção final](../firmware/tests/teste_buzzer/README.md). |
| **Alimentação:** powerbank USB | 1 | Montagem e condições elétricas validadas pelo grupo. A autonomia real em bateria, incluindo consumo e duração contínua, permanece por medir. |

## Equipamento Externo

| Componente | Qtd. | Função / Notas |
| :--- | :---: | :--- |
| **Gateway LoRa:** SenseCAP M2 Multi-Platform LoRaWAN Indoor Gateway | 1 | Comunicação bidirecional confirmada no ensaio isolado e percurso integrado validado pelo grupo, incluindo uplink com fix e reposição pelo dashboard. |
| **Servidor Central:** Computador (PC) | 1 | Executar os serviços da central, base de dados e tratamento de dados para exibição no dashboard. |
| **Apoio de demonstração:** DJI Tello / RoboMaster TT | 1 | Rede, GNSS, vídeo e voo supervisionado da revisão atual validados pelo grupo. No RoboMaster TT, o módulo ESP32 lê o GPS externo e disponibiliza a ponte UART/UDP no modo router. [Procedimento](../central/RUNBOOK-DRONE.md) |
