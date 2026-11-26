# Central

Central em Node.js e React para apresentar dispositivos, eventos e alertas. O backend recebe uplinks FPort 3 v1 por MQTT da TTN e enfileira `RESET_NORMAL` em FPort 4 pela API HTTPS da TTN. O ensaio isolado de 24 de novembro verificou o rádio nas duas direções pela consola TTN. Falta documentar o ensaio integrado com o dashboard. [Estado de validação](../docs/validation.md)

- [`backend/`](backend/README.md): API, simulador, regras, adaptadores anteriores e persistência.
- [`frontend/`](frontend/README.md): dashboard do wearable para o operador e área do técnico.

No PowerShell, a partir da raiz, executar `./central/iniciar-dashboard.ps1` para usar armazenamento em memória. O seletor **Simulação / Real** escolhe a origem dos eventos. Para receber uplinks, configurar [MQTT](frontend/README.md#receber-dados-reais-da-ttn-por-mqtt). Para repor o wearable pelo dashboard, seguir o [guia de Classe C e RESET_NORMAL](backend/TTN_DOWNLINK.md). Para manter histórico após reinício, iniciar o [backend com PostgreSQL](backend/README.md#executar-com-postgresql).
