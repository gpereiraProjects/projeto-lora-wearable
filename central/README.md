# Central

Central em Node.js e React para apresentar dispositivos, eventos e alertas. O backend e o dashboard suportam eventos simulados e o contrato FPort 3 v1. O backend recebe uplinks reais por MQTT da TTN; também pode pedir o downlink `RESET_NORMAL` FPort 4. A configuração das credenciais MQTT, da Classe C para downlinks e a validação fim a fim na placa ainda estão pendentes. Os quatro uplinks anteriores não validam este percurso. Em modo de demonstração os dados ficam em memória; o backend também dispõe de persistência PostgreSQL.

- [`backend/`](backend/README.md): API, simulador, regras, adaptadores anteriores e persistência.
- [`frontend/`](frontend/README.md): dashboard do wearable para o operador e área do técnico.

Para integração real, a central abre uma ligação de saída MQTT cifrada à TTN, sem endpoint público, e enfileira `RESET_NORMAL` pela API de downlinks da aplicação. O wearable tem de aceitar Classe C durante uma emergência; a confirmação regressa como evento FPort 3 tipo 5. Uma resposta positiva da API apenas confirma a entrada na fila, não a receção no wearable. A configuração está no [README do dashboard](frontend/README.md#receber-dados-reais-da-ttn-por-mqtt). Para iniciar a demonstração no PowerShell, a partir da raiz do projeto, executar `./central/iniciar-dashboard.ps1`.
