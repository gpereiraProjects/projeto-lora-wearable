# Central

Central em Node.js e React para apresentar dispositivos, eventos e alertas. O backend e o dashboard já suportam **eventos simulados** segundo o contrato FPort 3, com histórico e alertas. Em modo de demonstração os dados ficam em memória; o backend também dispõe de persistência PostgreSQL. O SenseCAP M2 já aparece como **Connected** na TTN e quatro uplinks de sketches anteriores chegaram à aplicação, mas a receção de uplinks FPort 3 reais pela central ainda não foi implementada nem testada.

- [`backend/`](backend/README.md): API, simulador, regras, adaptadores anteriores e persistência.
- [`frontend/`](frontend/README.md): dashboard do wearable para o operador e área do técnico.

Foi escolhida a integração **MQTT da TTN** para os uplinks reais; ainda faltam o subscritor, o descodificador binário FPort 3 e o ensaio fim a fim. Para iniciar a demonstração no PowerShell, a partir da raiz do projeto, executar `./central/iniciar-dashboard.ps1`. O [contrato de dados](../protocol/README.md) é a referência para o firmware e a central. Ver também a [configuração do gateway](../docs/gateway.md) e a [validação](../docs/validation.md).
