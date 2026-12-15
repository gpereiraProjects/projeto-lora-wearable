# LoRa Guardian

Protótipo académico para acompanhar um trabalhador isolado. O wearable usa uma LILYGO LoRa V1.3 (ESP32/SX1276), ECG analógico DFRobot SEN0213, acelerómetro ADXL335, GPS NEO-M8N, OLED, botão e avisador eletromagnético ativo **TMB12A05**, comandado pelo **GPIO23** na montagem final. Comunica por LoRaWAN através de um gateway SenseCAP M2 para a The Things Stack (TTN) e para a central.

## Estado da implementação

- O wearable agenda heartbeats de **1 minuto em demonstração** (perfil por omissão) ou **5 minutos em produção**, sujeitos ao orçamento de rádio. Envia mensagens **FPort 3** de 24 bytes. Durante uma emergência persistente, suspende o heartbeat periódico e muda para Classe C para receber `RESET_NORMAL` em **FPort 4**. A confirmação regressa à central num uplink tipo 5 com o ID da emergência. [Protocolo](protocol/README.md) · [Perfis de firmware](firmware/wearable/README.md#compilar-e-selecionar-o-perfil)
- O backend recebe uplinks por **MQTT com TLS**, a partir de uma ligação de saída para a TTN. O operador enfileira `RESET_NORMAL` pela API HTTPS da TTN. O estado «na fila TTN» indica que o comando foi aceite para envio. O estado «confirmado pelo wearable» exige o uplink correspondente. [Configuração da central](central/backend/TTN_DOWNLINK.md)
- Três cliques consecutivos pedem SOS manual. Uma pressão contínua de 2 s, iniciada dentro da janela de 7 s, cancela uma suspeita automática. Uma emergência ativa mantém-se até à reposição pelo operador.
- O técnico marca o local e a duração do trabalho. O backend faz a atribuição por proximidade dos heartbeats e pede confirmação ao operador quando há várias atribuições ótimas. A central sinaliza atrasos mesmo com associação pendente. O operador pode combinar dados reais e simulados, gerir o catálogo e exportar o Excel do ensaio empresarial. [Percursos do dashboard](central/frontend/README.md)
- Em **24 de novembro**, os testes de bancada confirmaram o botão, os padrões sonoros e o percurso LILYGO ↔ SenseCAP M2 ↔ TTN para OTAA, ACK da sonda de arranque, alarme fictício e `RESET_NORMAL` com a respetiva confirmação. Em **25 de novembro**, o GPS isolado obteve uma posição compatível com o local e o ECG isolado manteve 200 Hz sem lacunas no excerto registado, com estimativas de BPM intermitentes. [Resultados de validação](docs/validation.md)

O grupo reportou receção de dados no dashboard após associar o DevEUI e a manutenção da emergência após reiniciar a placa. O ADXL335 tem calibração medida em seis orientações e o V2.1a foi ensaiado fisicamente nos modos sombra e ativo. O grupo confirmou em ensaios funcionais/físicos a montagem e condições elétricas, a leitura ECG/BPM em operação, o uplink com fix GPS, a reposição completa pelo dashboard, a revisão atual do Tello/RoboMaster TT e a interface nos estados e tamanhos utilizados. Permanece em aberto apenas a autonomia real em bateria, com medição de consumo e duração contínua. [Validação](docs/validation.md) · [Pinagem](hardware/wiring.md)

A área **Drone** reúne [ArduPilot SITL](central/backend/docs/sitl-execution.md), [GPS do RoboMaster TT via HTTPS](central/backend/docs/esp32-tt-gps.md) e a consola SDK do Tello com vídeo. Os comandos físicos do Tello estão bloqueados por omissão. [Runbook do drone](central/RUNBOOK-DRONE.md)

## Modelo de queda e dados locais

Random Forest V2.1a: 60 árvores, 18 features, janela de 200 amostras a 100 Hz, passo 25, pico >=2 g com `55 <= peak_idx <= 140`, limiar `0,50` e confirmação de duas janelas positivas consecutivas. A configuração atual é `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`; um resultado ML indisponível, inválido ou expirado usa a heurística em fallback. O pipeline está em [firmware/ml](firmware/ml/README.md), com [dependências Python](firmware/ml/requirements.txt) e [datasets locais](firmware/ml/datasets/README.md).

O grupo reportou validação física na placa em modo sombra e modo ativo: repouso estável na mesa com score aproximadamente 0,12–0,15, rejeição de pousagens na mesa, sentar e saltos, e deteção de queda em tempo real. A inferência observada foi aproximadamente 0,6 ms, com `acc_gaps=0` nos excertos reportados. Estes resultados descrevem os cenários funcionais/físicos validados pelo grupo, sem extrapolar uma taxa geral de acerto, cobertura de novos utilizadores ou validação clínica. [Evidências e limites](docs/validation.md).

## Iniciar o dashboard

No PowerShell, a partir desta pasta, executar `.\central\iniciar-dashboard.ps1`. O script prepara o PostgreSQL no Docker e abre o dashboard em `http://127.0.0.1:5173/`. Usar `-Demo` para armazenamento em memória. Os filtros **Real**, **Simulação** e **Ambos** controlam os dados apresentados. Para receber dados da TTN é preciso configurar MQTT no backend. [Arranque com o Docker](central/README.md#arranque-com-o-docker) · [Configuração MQTT](central/frontend/README.md#receber-dados-reais-da-ttn-por-mqtt)

## Organização

| Local | Conteúdo |
| --- | --- |
| [`firmware/wearable/`](firmware/wearable/README.md) | Firmware modular e instruções do wearable. |
| [`firmware/ml/`](firmware/ml/README.md) | Calibração, treino V2.1a, baseline V1 histórico e guia dos datasets privados. |
| [`firmware/tests/`](firmware/tests/README.md) | Testes isolados de periféricos e ensaio integrado com sensores simulados. |
| [`central/`](central/README.md) | Backend, integração TTN e dashboard. |
| [`protocol/`](protocol/README.md) | Contrato FPort 3/FPort 4 entre wearable e central. |
| [`hardware/`](hardware/) | Componentes e ligações físicas. |
| [`docs/`](docs/) | Arquitetura, gateway e validação. |
| [`apresentacao/`](apresentacao/) | Apresentação do projeto e modelo de planeamento. |
| [`prototipo/`](prototipo/) | Esboço e modelos CAD do protótipo. |

## Reprodução e limites da validação

1. Para reproduzir rádio e reposição, seguir o [ensaio integrado](firmware/tests/README.md#simulação-de-ponta-a-ponta), correlacionando o mesmo ID no Monitor Série, TTN e dashboard. O percurso integrado foi testado e validado pelo grupo; estas instruções permitem reproduzi-lo.
2. Para repetir os ensaios de queda, usar o [pipeline V2.1a](firmware/ml/README.md) e a calibração do sensor montado. Quedas muito amortecidas com pico inferior a 2 g podem não satisfazer a guarda do ML; a cobertura de utilizadores continua limitada.
3. Medir o consumo e a duração contínua para determinar a [autonomia real em bateria](docs/validation.md#autonomia-real-em-bateria), a única validação funcional/física ainda em aberto.

Não publicar chaves LoRaWAN, tokens, palavras-passe ou dados biométricos identificáveis no repositório.
