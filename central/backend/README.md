# LoRa Guardian — backend

## Arranque principal e configuração única

Na raiz do projeto, executar `.\central\iniciar-dashboard.ps1`; acrescentar `-Demo` para forçar apenas `STORAGE=memory`, sem `.env.demo`. O drone integra o dashboard e segue a configuração de `central/backend/.env`, tal como TTN, SITL, Tello e HTTPS. Num checkout novo, copiar `central/backend/.env.example` para `.env` nesse diretório, sem sobrescrever configuração existente.

O lançador dá precedência ao `.env` sobre o ambiente herdado; os overrides de armazenamento, endereço local e proxy são aplicados depois. As flags de voo omitidas ficam desativadas. `COOKIE_SECURE` controla cookies HTTPS e `WEB_ORIGINS` as origens autorizadas. Hash GPS, hotspot ou TLS indisponíveis impedem apenas o proxy HTTPS, com avisos. As restrições do SITL mantêm-se. Não são necessários flags de seleção de perfil drone.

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

Executar `npm run dev` para arrancar no modo dev com watch ou `npm start` para arrancar sem watch. O backend usa a base `guardian` em `localhost:55432` com a configuração local de [`compose.yaml`](compose.yaml). Para usar outro PostgreSQL, definir `DATABASE_URL` no ambiente ou num ficheiro local `.env`. `STORAGE=postgres` é o modo por omissão; `STORAGE=memory` seleciona memória. Outros valores são rejeitados pela configuração.

O `compose.yaml` mantém o nome de projeto `lora-guardian` e o volume persistente anterior. `npm run db:down` para os contentores sem apagar os dados. O modo demo não exige Docker.

Também podes usar uma instalação local do PostgreSQL. No pgAdmin, liga ao servidor em `127.0.0.1:5432` (ou à porta que configuraste), cria um utilizador PostgreSQL com login e uma base `guardian` da qual esse utilizador é proprietário. O backend cria as tabelas automaticamente. Exemplo de configuração em `central/backend/.env`:

```dotenv
STORAGE=postgres
DATABASE_URL=postgresql://guardian_app:<PASSWORD_URL_ENCODED>@127.0.0.1:5432/guardian
HOST=127.0.0.1
PORT=3001
WEARABLE_ASSOCIATION_RADIUS_M=50
```

Adapta a porta para `55432` se usares o Docker Compose do projeto. Mantém no mesmo ficheiro a configuração TTN existente. Codifica os caracteres reservados da palavra-passe do PostgreSQL na URL (por exemplo, `@` torna-se `%40`).

Depois do arranque, um operador autenticado pode criar técnicos em **Técnicos → + Técnico**. A rota `POST /api/technicians` insere a conta em `users` e torna-a utilizável de imediato. O comando de terminal continua disponível para preparar contas antes do arranque:

```sh
npm run user:create -- operator operador@guardian.local "Operador"
npm run user:create -- technician tecnico@guardian.local "Técnico"
npm start
```

Cada comando pede uma palavra-passe de pelo menos 12 caracteres, sem a mostrar no terminal. Em PostgreSQL, as contas ficam em `users`, com hash e salt, os wearables ficam em `devices`, os trabalhos em `work_sessions` e o catálogo em `task`. Na migração, o backend passa os dispositivos e trabalhos existentes do documento de estado para as tabelas. A conta de um técnico anterior pode ser ativada com o mesmo email para preservar a ligação a esses trabalhos.

## Organização

```text
backend/
├── src/
│   ├── domain/
│   │   ├── associationMatching.js
│   │   ├── contracts.js
│   │   ├── engine.js
│   │   ├── engine.test.js
│   │   ├── gps.test.js
│   │   └── workAssociation.test.js
│   ├── drones/
│   │   ├── drone.js
│   │   ├── drone.test.js
│   │   ├── droneDispatch.js
│   │   ├── droneDispatch.test.js
│   │   ├── droneGps.js
│   │   ├── droneGps.test.js
│   │   ├── gpsProxyTarget.js
│   │   ├── gpsProxyTarget.test.js
│   │   ├── launcherDrone.test.js
│   │   ├── missionExecution.js
│   │   ├── missionExecution.test.js
│   │   ├── sitlControl.js
│   │   ├── telloGateway.js
│   │   ├── telloGateway.test.js
│   │   ├── telloProbe.js
│   │   ├── telloProbe.test.js
│   │   ├── telloVideo.js
│   │   └── telloVideo.test.js
│   ├── http/
│   │   ├── accountsRoutes.js
│   │   ├── app.js
│   │   ├── app.test.js
│   │   ├── auth.js
│   │   ├── authRoutes.js
│   │   ├── config.test.js
│   │   ├── deleteDevice.js
│   │   ├── deleteDevice.test.js
│   │   ├── deleteTechnician.js
│   │   ├── deleteTechnician.test.js
│   │   ├── devicesRoutes.js
│   │   ├── dronesRoutes.js
│   │   ├── incidentsRoutes.js
│   │   ├── jobsRoutes.js
│   │   ├── simulationRoutes.js
│   │   ├── snapshots.js
│   │   ├── ws.js
│   │   └── ws.test.js
│   ├── persistence/
│   │   └── store.js
│   ├── simulation/
│   │   ├── enterpriseSimulation.js
│   │   ├── enterpriseSimulation.test.js
│   │   ├── simulationReport.js
│   │   └── xlsx.js
│   ├── ttn/
│   │   ├── identity.test.js
│   │   ├── protocol.js
│   │   ├── protocol.test.js
│   │   ├── ttnDownlink.js
│   │   ├── ttnMqtt.js
│   │   ├── ttnMqtt.test.js
│   │   ├── ttnUplink.js
│   │   ├── wearable.js
│   │   └── wearable.test.js
│   ├── config.js
│   └── index.js
├── docs/
├── migrations/
├── scripts/
├── .env.example
├── compose.yaml
├── package.json
├── package-lock.json
├── TTN_DOWNLINK.md
└── README.md
```

`src/config.js` reúne leitura, defaults e validação por área (storage, HTTP, TTN e drones). Não carrega `.env` nem captura o ambiente durante o import: `index.js` e os scripts chamam `loadEnvironment()` explicitamente e leem a configuração depois dos overrides. As funções aceitam ambiente injetado para testes; configurar MQTT/HTTPS só é obrigatório quando esse percurso é utilizado. Os erros de configuração não reproduzem credenciais. As flags de voo omitidas ficam desativadas; o adaptador e o controlo SITL conservam as verificações de loopback, instalação e processo autorizado.

`http/app.js` coordena a aplicação e mantém a fila de alterações/persistência. `http/ws.js` trata upgrades, sessões, publicação e encerramento WebSocket; `http/snapshots.js` mantém a filtragem por utilizador. Os módulos `*Routes.js` registam autenticação, trabalhos, contas, dispositivos, simulação, incidentes e drones nas mesmas posições relativas aos middlewares: público → sessão autenticada → operador. A ingestão GPS conserva a autenticação de dispositivo independente. A API e o formato das mensagens WebSocket mantêm-se.

Sem workspaces npm ou pasta partilhada. A API é responsável pelos contratos, validação e regras. O frontend mantém apresentação, estado transitório da consola e uma ação de trabalho guardada localmente por técnico para reconciliação offline; a API mantém os contratos e a decisão persistente.

## Contas de demonstração

Em modo memória, o operador de demonstração é `operador@guardian.local` e os técnicos vão de `tecnico1@guardian.local` a `tecnico6@guardian.local`. Define `DEMO_PASSWORD` com `<PALAVRA_PASSE_DEMO>` no ambiente ou no `.env` local. Em ambos os modos, as sessões de login expiram após oito horas e são invalidadas ao reiniciar a API.

## Verificar

```sh
npm run check
npm test
npm run test:postgres
```

O último comando exige PostgreSQL e permissão para criar bases. Cria uma base temporária `guardian_test_<UUID>` e remove apenas essa base. `POSTGRES_TEST_URL` permite selecionar um servidor de teste.

## Integração e limites

As funcionalidades descritas abaixo estão implementadas. Termos como atribuição pendente, simulação em curso e comando à espera de confirmação descrevem estados de execução, não trabalho de desenvolvimento. A cobertura de testes e os limites das evidências externas estão consolidados em [validação](../../docs/validation.md).

### Trabalhos dos técnicos

Em PostgreSQL, o técnico envia `POST /api/work/start` com `operationId`, `task`, `site`, `durationMinutes` e `plannedLocation: { latitude, longitude }`. O operador adiciona tipos de trabalho através de `POST /api/tasks` com `{ name }`. A migração `003-task-catalog.sql` cria o catálogo `task (id, name)`, conserva os quatro tipos iniciais e liga os registos existentes através de `work_sessions.task_id`. A origem pode ser indicada em `deviceSource` (`real` por defeito ou `simulated` para ensaios).

Uma sessão com ponto marcado começa com `deviceId: null` e `associationStatus: "pending"`. Um heartbeat recebido após o início, com GPS válido e idade total até 60 segundos, torna candidato um wearable livre da origem escolhida dentro do raio configurado. A API espera 15 segundos para reunir candidatos da mesma zona, maximiza o número de trabalhos associados e depois minimiza a soma das distâncias arredondadas ao metro.

Se houver mais do que uma atribuição ótima, os trabalhos afetados aguardam confirmação em **Trabalhos → Atribuições a confirmar**. O operador consulta os candidatos e a hora do heartbeat usado. A central reserva esses candidatos até à decisão e regista o operador e a hora da atribuição manual. A associação mantém-se até ao fim do trabalho. O ponto marcado pelo técnico continua disponível como referência.

O estado da API inclui os trabalhos e, para cada prazo excedido, um alerta `overdue` ligado à sessão, mesmo quando o wearable ainda está por associar. O prazo e a associação são verificados no backend a cada três segundos.

### Dashboard e simulador FPort 3

O backend valida os cinco eventos FPort 3 v1 (`manual_sos`, `automatic_alarm`, `cancelled`, `heartbeat`, `reset_normal`), recebe uplinks TTN por MQTT e descodifica o payload binário de 24 bytes. O simulador emite os eventos normais sem inventar dados para dispositivos reais.

O operador regista os wearables reais com ID interno, nome e DevEUI único. O registo manual e o ensaio empresarial disponibilizam os wearables simulados. No arranque, o backend retira os cinco dispositivos simulados de exemplo das versões anteriores. Os que estão ligados a trabalhos ou ocorrências são arquivados para preservar o histórico.

O prazo do aviso de contacto em falta é de 11 minutos por defeito e pode ser alterado pelo operador entre 6 e 1440 minutos. No primeiro arranque com esta versão, um valor antigo de 75 minutos passa para 11 minutos. Heartbeats simulados são gerados inicialmente e depois a cada 5 minutos. Pausar um protótipo simulado interrompe o contacto periódico. O simulador também permite enviar eventos manuais para testar estados. Em modo de demonstração em memória, o estado perde-se ao reiniciar.

**Iniciar Simulação** cria entre 50 e 200 trabalhos em simultâneo, com 15 a 90 minutos de duração. Cada trabalho tem um técnico fictício, um wearable próprio e coordenadas sorteadas em zonas de Portugal Continental. Os cenários são sorteados por trabalho com as probabilidades de 15% de queda, 10% de irregularidade cardíaca, 5% das duas causas, 10% de perda de um heartbeat, 5% de desconexão e 55% de funcionamento normal. Em emergência, a emissão periódica desse wearable fica suspensa.

**Terminar Simulação** contabiliza os trabalhos ainda ativos como interrompidos, gera o Excel e apaga os dispositivos, técnicos fictícios, trabalhos, incidentes e telemetria desse ensaio. Em PostgreSQL, a tabela `simulation_reports` guarda o Excel na mesma transação que remove os dados operacionais. O relatório é entregue ao terminar e pode voltar a ser descarregado depois de reiniciar. A latência de incidentes é medida entre a geração no backend e a primeira confirmação da interface de um operador com os dados simulados visíveis.

No arranque, o backend recupera eventuais dados de ensaios antigos identificados pelo ID da simulação, guarda o que estiver disponível em Excel e limpa esses registos. Se a simulação ainda estiver em curso, o backend retoma-a.

| Função | Rotas autenticadas do operador |
| --- | --- |
| Simulação empresarial | `POST /api/simulation/start`, `POST /api/simulation/:id/observations`, `POST /api/simulation/:id/stop` para terminar e descarregar o Excel e `GET /api/simulation/:id/report` para voltar a descarregá-lo. |
| Controlo de um wearable simulado | `POST /api/simulator/:id/configure` para posição, validade e pausa, `POST /api/simulator/:id/event` para tipo e causa e `POST /api/simulator/:id/restart`. Abrange wearables registados manualmente e os da simulação empresarial em curso. |
| Limiar de contacto | `POST /api/settings/contact` com `minutes`. |

No ensaio empresarial, o Excel distingue os incidentes e heartbeats forçados pelo operador dos previstos pelo agendamento. Se chegar a hora de um alarme agendado para um wearable já em emergência, o alarme é registado no resumo como omitido e os restantes cenários prosseguem.

Percurso dos uplinks: **dispositivo → SenseCAP M2 EU868 → The Things Stack Sandbox → MQTT do backend → dashboard por WebSocket**. [Gateway](../../docs/gateway.md)

Para ligar o MQTT, criar ou editar `.env` na pasta do backend e definir `TTN_MQTT_ENABLED`, `TTN_MQTT_API_KEY`, `TTN_APPLICATION_ID` e `TTN_MQTT_URL` conforme o [guia de integração](docs/integracao.md). O cliente usa uma ligação TLS de saída, subscreve `v3/grupo4-pratica2@ttn/devices/+/up` com QoS 0 e volta a subscrever após reconexão. O backend valida FPort 3, a identidade da aplicação e do dispositivo, o DevEUI registado e o payload binário antes de atualizar os incidentes.

O diagnóstico TTN é exclusivo do operador e mostra o estado da ligação MQTT e os últimos uplinks recebidos, aceites e rejeitados desde o arranque do backend. A central envia as atualizações por WebSocket. O diagnóstico inclui hora de receção na central, DevEUI, FPort e motivo de rejeição quando disponíveis. Os detalhes de rádio e os eventos OTAA são consultados na consola TTN.

A aba **Log MQTT** mostra as últimas 200 mensagens recebidas nos tópicos de uplink da aplicação, por ordem de receção. A linha mantém a mesma hora e identidade durante a validação e após o processamento. Os contadores de recebidas, aceites, rejeitadas e duplicadas abrangem todas as mensagens desde o arranque, incluindo as que já saíram da lista. O log e os contadores ficam em memória e são reiniciados com o backend.

O operador envia `RESET_NORMAL` pela API HTTPS da TTN com `TTN_API_KEY`. A confirmação chega por MQTT num evento `reset_normal` com o ID da emergência. O ensaio isolado confirmou o rádio a partir da consola TTN. O pedido no dashboard, o enfileiramento HTTPS e o tratamento do tipo 5 estão implementados e cobertos por testes de contrato/API. O grupo confirmou a validação funcional/física do percurso integrado LoRaWAN/TTN, incluindo uplink com fix GPS e reposição completa pelo dashboard, com retorno da confirmação do wearable. [Guia do downlink](TTN_DOWNLINK.md) · [Resultados](../../docs/validation.md)

O cancelamento de suspeita fica em auditoria. O operador assume e encerra incidentes ativos.

A API escuta em `127.0.0.1`, usa cookies HttpOnly/SameSite e limita os dados de cada técnico. Não expor com credenciais de demonstração.

### Drone

O [runbook do drone](../RUNBOOK-DRONE.md) descreve o arranque local, o teste HTTPS do GPS do ESP32, o diagnóstico SDK, o vídeo e as verificações de voo. A ordem no perfil integrado é PostgreSQL, backend com `.env`, proxy HTTPS e frontend. A execução [ArduPilot SITL](docs/sitl-execution.md) é experimental, usa MAVLink e está desativada por omissão. O Tello real usa o gateway SDK e também mantém o voo desativado por omissão.

| Comando em `central/backend` | Processo |
| --- | --- |
| `npm run start:tt:console` | Backend com `.env`. |
| `npm run start:tt:https` | Proxy GPS HTTPS com `.env`. |

Escolher apenas um dos comandos de backend e iniciar o proxy à parte se estiver a arrancar manualmente. Usar `Ctrl+C` no lançador integrado ou nos terminais dos processos manuais.

## GitHub

`backend` e `frontend` têm dependências npm independentes. O ficheiro versionado `.env.example` documenta a configuração; os comandos `*:demo` aplicam o override em memória. Configuração local e credenciais ficam em `.env`, ignorado pelo Git, junto com dependências instaladas, logs e builds.

## Passwords locais de desenvolvimento

`DEMO_PASSWORD` e `POSTGRES_PASSWORD` dos exemplos usam placeholders explícitos. Defina valores locais no `.env`, que não é versionado; o Compose lê `POSTGRES_PASSWORD`. Sem `DATABASE_URL`, o backend usa essa variável para a ligação local. Se definir `DATABASE_URL`, as credenciais devem coincidir com a base existente. Alterar a variável do Compose não redefine a password de um volume PostgreSQL já inicializado. A configuração `.env` existente não é substituída pela reorganização.
