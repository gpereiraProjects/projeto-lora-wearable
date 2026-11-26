# LoRa Guardian — backend

API em **Node.js + JavaScript (ES Modules)**. Executa diretamente com Node, sem compilação ou TypeScript. O dashboard está em `../frontend` e tem instalação independente.

## Executar em demonstração

Requer Node.js 22.12+ e npm. Num terminal nesta pasta:

```sh
npm ci
npm run dev:demo
```

API: http://localhost:3001. O modo demo usa memória e perde os dados quando o processo termina. `npm run start:demo` executa sem watch. Num segundo terminal, iniciar o frontend.

## Executar com PostgreSQL

Com Docker Desktop iniciado, nesta pasta:

```sh
npm ci
npm run db:up
```

Executar `npm run dev` para arrancar em desenvolvimento com watch ou `npm start` para arrancar sem watch. O backend usa a base `guardian` em `localhost:55432` com a configuração local de [`compose.yaml`](compose.yaml). Para usar outro PostgreSQL, definir `DATABASE_URL` no ambiente ou num ficheiro local `.env`. O modo PostgreSQL é usado quando `STORAGE` tem um valor diferente de `memory` ou está por definir.

O `compose.yaml` mantém o nome de projeto `lora-guardian` e o volume persistente anterior. `npm run db:down` para os contentores sem apagar os dados. O modo demo não exige Docker.

## Organização

```text
backend/
├── src/
│   ├── index.js          # Arranque e ciclo do simulador
│   ├── app.js            # API HTTP, permissões e WebSocket
│   ├── auth.js           # Contas e sessões
│   ├── engine.js         # Dispositivos, trabalhos, simulador e alertas
│   ├── ttnMqtt.js        # Subscrição MQTT de uplinks TTN
│   ├── ttnUplink.js      # Descodificação FPort 3 do envelope TTN
│   ├── wearable.js       # Contrato e validação dos eventos FPort 3
│   ├── drone*.js         # Integrações experimentais de drones
│   ├── store.js          # PostgreSQL
│   ├── domain/contracts.js  # Validação dos dados com Zod
│   └── *.test.js         # Testes do sistema
├── scripts/              # Verificações de sintaxe e persistência
├── docs/                 # Documentação e apresentação original
├── compose.yaml
└── .env.demo
```

Sem workspaces npm ou pasta partilhada. A API é responsável pelos contratos, validação e regras. O frontend contém apenas o modelo de apresentação.

## Contas de demonstração

Operador: `operador@guardian.local`. Técnico real inicial: `tecnico1@guardian.local`. Técnicos simulados: `tecnico2@guardian.local` a `tecnico6@guardian.local`. Palavra-passe local: `CHANGE_ME_DEV_ONLY`, configurável por `DEMO_PASSWORD`. As contas são fictícias; não existe ainda gestão de contas para produção. As sessões expiram após oito horas e são invalidadas ao reiniciar a API.

## Verificar

```sh
npm run check
npm test
npm run test:postgres
```

O último comando exige PostgreSQL e permissão para criar bases. Cria uma base temporária `guardian_test_<UUID>` e remove apenas essa base. `POSTGRES_TEST_URL` permite selecionar um servidor de teste.

## Integração e limites

### Dashboard e simulador FPort 3

O backend valida os cinco eventos FPort 3 v1 (`manual_sos`, `automatic_alarm`, `cancelled`, `heartbeat`, `reset_normal`), recebe uplinks TTN por MQTT e descodifica o payload binário de 24 bytes. O simulador emite os eventos normais sem inventar dados para dispositivos reais.

O limiar de contacto em falta inicia-se em 75 minutos e pode ser alterado pelo operador entre 31 e 1440 minutos. Heartbeats simulados são gerados inicialmente e depois a cada 30 minutos. Pausar um protótipo simulado interrompe o contacto periódico; o simulador também permite enviar eventos manuais para testar estados. Em modo de demonstração em memória, o estado perde-se ao reiniciar.

Endpoints autenticados do operador: `POST /api/settings/contact` (`minutes`), `POST /api/simulator/:id/configure` (posição, validade GPS/BPM/UTC e pausa), `POST /api/simulator/:id/event` (tipo e causa) e `POST /api/simulator/:id/restart`. Os controlos antigos de cenários/«Estou bem» foram desativados na API por não corresponderem ao FPort 3.

Percurso dos uplinks: **dispositivo → SenseCAP M2 EU868 → The Things Stack Sandbox → MQTT do backend → dashboard por WebSocket**. [Gateway](../../docs/gateway.md)

Para ligar o MQTT, criar ou editar `.env` na pasta do backend e definir `TTN_MQTT_ENABLED`, `TTN_MQTT_API_KEY`, `TTN_APPLICATION_ID` e `TTN_MQTT_URL` conforme o [guia de integração](docs/integracao.md). O cliente usa uma ligação TLS de saída, subscreve `v3/grupo4-pratica2@ttn/devices/+/up` com QoS 0 e volta a subscrever após reconexão. O backend valida FPort 3, a identidade da aplicação e do dispositivo, o DevEUI registado e o payload binário antes de atualizar os incidentes.

O operador envia `RESET_NORMAL` pela API HTTPS da TTN com `TTN_API_KEY`. A confirmação chega por MQTT num evento `reset_normal` com o ID da emergência. O ensaio isolado confirmou o rádio a partir da consola TTN. Falta confirmar o percurso iniciado no dashboard. [Guia do downlink](TTN_DOWNLINK.md) · [Resultados](../../docs/validation.md)

O cancelamento de suspeita fica em auditoria. O operador assume e encerra incidentes ativos. A execução [ArduPilot SITL](docs/sitl-execution.md) é experimental e está desativada por omissão. Há também [ingestão HTTPS do GPS do RoboMaster TT](docs/esp32-tt-gps.md) e um [diagnóstico do Tello no solo](docs/tello-ground-test.md).

A API escuta em `127.0.0.1`, usa cookies HttpOnly/SameSite e limita os dados de cada técnico. Não expor com credenciais de demonstração.

## GitHub

`backend` e `frontend` têm dependências npm independentes. O ficheiro versionado `.env.demo` seleciona armazenamento em memória. Configuração local e credenciais ficam em `.env`, ignorado pelo Git, junto com dependências instaladas, logs e builds.
