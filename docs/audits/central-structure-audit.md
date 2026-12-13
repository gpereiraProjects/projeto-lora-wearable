# Auditoria estrutural da central — LoRa Guardian

> Registo histórico de uma fase anterior da organização da central. Os estados e caminhos abaixo descrevem essa revisão; consultar a [documentação atual da central](../../central/README.md) e a [validação consolidada](../validation.md).

Data: 11 de dezembro de 2026. Âmbito: central/ e documentação de raiz relacionada.
A auditoria inicial foi apenas de leitura. Esta edição regista também a Fase 1 autorizada pelo utilizador. Não inclui valores de credenciais, tokens, hashes ou passwords.

## Resumo executivo

A central separa módulos de MQTT, downlink, persistência e simulação, mas concentra HTTP/WebSocket em app.js e várias regras em engine.js. O frontend separa vistas por componente, com estrutura plana. Os problemas principais eram configuração sem exemplo no backend, comandos com perfis ausentes, runbook eliminado e documentação dispersa. Não foram comprovados achados críticos. A integração do drone é uma opção funcional normal do dashboard: a proposta inicial de central/experimental/drones/ foi descartada por instrução do utilizador. Não se executou reorganização de código.

## Estrutura observada

```text
central/
  README.md, iniciar-dashboard.ps1, verificar-drone.ps1, RUNBOOK-DRONE.md
  backend/
    package.json, package-lock.json, compose.yaml, README.md, TTN_DOWNLINK.md
    .env (local), .env.drone-tt (backup local), .tt-tls/
    migrations/ (001-drone-gps.sql, 002-users-work.sql, 003-task-catalog.sql)
    scripts/ (contas, lançador, diagnóstico e verificações PostgreSQL/SITL/Tello)
    docs/ (integração, drones e idealização)
    src/ (API, motor, persistência, TTN, drones, simulação e testes)
      domain/contracts.js
  frontend/
    package.json, package-lock.json, vite.config.js, index.html, README.md
    .env.example, public/ (marca/fontes), dist/ (build local ignorado)
    src/ (vistas, componentes, hooks, utilitários, estilos e testes)
```

## Achados priorizados da auditoria inicial

### 1. Organização

- **Médio:** HTTP, WebSocket, autenticação e coordenação de operações concentram-se em `central/backend/src/app.js:90-645`.
- **Médio:** `central/backend/src/engine.js:261-854` agrega ingestão, associação, trabalhos, incidentes e simulação. O algoritmo de matching já está em `associationMatching.js`, importado na linha 10.
- **Baixo:** estrutura plana do frontend; `central/frontend/src/main.jsx:31-57,268-301` inclui coordenação da vista do técnico; `WearableDashboard.jsx:114,229,286,324` reúne incidentes, simulador e estado.
- **Contexto funcional, não defeito a eliminar:** drone montado no backend (`index.js:39-47`, `app.js:422-438`) e painel do operador (`WearableDashboard.jsx:8,614`). Manter integrado conforme orientação do utilizador.
- Separações adequadas: `ttnMqtt.js:6`, `ttnUplink.js:13`, `ttnDownlink.js:3`, `store.js:18`, `simulationReport.js`, `xlsx.js`; API e WebSocket do navegador em `central/frontend/src/client.js:14-75`.

### 2. Configuração e Git

- **Médio, corrigido na Fase 1:** ausência de `.env.example` no backend e configuração dependente de perfis locais. Agora existe um exemplo organizado por secções e o lançador lê `.env`.
- **Médio, pendente:** defaults de credenciais de desenvolvimento hardcoded em `central/backend/compose.yaml:6-8`, `src/store.js:6`, `scripts/verify-drone-gps-postgres.js:5` e `scripts/verify-postgres.js:12-13`; fallback de `DEMO_PASSWORD` em `src/index.js:38`. Valores omitidos. Não se alterou store.js nesta fase.
- **Baixo, corrigido:** `.cnf` e `.csr` específicos da máquina rastreados em `central/backend/.tt-tls/`; retirados apenas do índice e diretório ignorado. Ficheiros locais preservados.
- Os `.env` reais, chaves/certificados, dependências e dist estão ignorados. Não se encontraram `.env` reais rastreados. Evidência: `.gitignore:1-8,21-29` e os `.gitignore` dos pacotes, cruzados com `git ls-files` e `git check-ignore`.

### 3. Higiene e duplicação

- **Médio, pendente:** rota `central/backend/src/app.js:506-520` rejeita sempre cenários antigos; resposta de sucesso na linha 517 é inalcançável nesse percurso.
- **Baixo, pendente:** `central/frontend/src/alertNotifications.js` e `missionTracking.js` só têm referências encontradas nos respetivos testes (`alertNotifications.test.js:8`, `missionTracking.test.js:3`). Não apagar sem decidir integrar/remover.
- **Baixo, pendente:** enumeração de eventos em `central/backend/src/ttnUplink.js:19-22` e `wearable.js:12`; etiquetas em `central/frontend/src/eventLabels.js:1-7`; contrato documental em `protocol/README.md:13-19`. Não foi comprovada divergência. FPorts em `ttnUplink.js:17` e `ttnDownlink.js:20` são constantes do protocolo.
- **Baixo, pendente:** documentação de sistema e hardware em `central/backend/docs/idealizacao.md:3,27-35,50-60`, sobreposta a docs/ e protocol/. Não se auditou firmware/hardware.
- Não foram encontrados exports XLSX, logs, bases locais ou backups avulsos dentro de central/ no inventário inicial, fora das dependências. dist/ é um build normal ignorado. `scripts/provision-drone-tt.js:5-9` referencia deliberadamente firmware fora da central.

### 4. Arranque e dependências

- **Médio, corrigido:** scripts demo apontavam para `.env.demo` ausente; agora `scripts/start-demo.js` aplica `STORAGE=memory` ao `.env` único. O lançador também aplica esse override sem ficheiro adicional.
- **Médio, corrigido:** comandos `start:tt:video-direct` e `start:tt:xiaomi` exigiam perfis ausentes; removidos de `central/backend/package.json` e documentação operacional.
- **Baixo, corrigido:** Recharts declarado sem imports no frontend; removido do manifesto, lockfile e README.
- **Baixo, pendente:** portas repetidas em `central/iniciar-dashboard.ps1` e `central/frontend/vite.config.js:7,14-15`; lançador mantém portas locais fixas.
- **Baixo/contexto:** SITL depende de instalação Mission Planner e loopback em `central/backend/src/sitlControl.js:11-21,61`. Restrições de controlo preservadas.
- Os caminhos do lançador partem de PSScriptRoot; processos têm WorkingDirectory explícito. Ferramentas Vite/Tailwind estão em devDependencies; restantes dependências diretas têm utilização identificada.

### 5. Documentação

- **Médio, corrigido:** runbook estava eliminado no working tree e era referenciado em README.md, docs/architecture.md, READMEs da central e guias drone. Restaurado via Git e adaptado ao `.env` único.
- **Médio, corrigido:** README do backend descrevia `.env.demo` como versionado, apesar de ausente.
- **Baixo, corrigido:** frontend anunciava Recharts sem uso.
- Arquitetura global: `docs/architecture.md:3-30`; transportes do drone: linhas 34-41. Independência do transporte LoRaWAN não implica necessidade de separar o drone do dashboard.

## Fusão local sem exposição de segredos

Foram comparadas as chaves de `.env` e `.env.drone-tt` por parsing dotenv. Não havia conflitos de valores. `HOST`, `PORT` e `STORAGE` estavam duplicadas e iguais. Foram copiadas apenas as 19 chaves exclusivas do backup, mantendo todas as atribuições originais do `.env`. O backup foi mantido intacto.

Chaves acrescentadas: DRONE_TT_TOKEN_SHA256, TT_HTTPS_HOST, TT_HTTPS_PORT, TT_TLS_KEY, TT_TLS_CERT, DRONE_ENABLED, DRONE_ENDPOINT, DRONE_EXECUTION_ENABLED, TELLO_ENABLED, TELLO_BIND, TELLO_HOST, TELLO_FLIGHT_ENABLED, TELLO_RELAY_TOKEN, TELLO_VIDEO_ENABLED, TELLO_VIDEO_PORT, TELLO_FFMPEG, TELLO_ROUTER_MODE, TELLO_LOCAL_PORT, TELLO_KEEPALIVE_COMMAND.

## Inventário de ambiente após Fase 1

Caminhos abaixo relativos à raiz. Documentação avaliada nos READMEs backend/frontend; o novo exemplo é o contrato completo de configuração. Nomes de variáveis do sistema não exigem entradas no exemplo. A tabela não contém valores.

| Variável | Onde é usada | No .env.example? | Documentada? | Problema/Observação |
|---|---|---|---|---|
| `API_PROXY_TARGET` | `central/frontend/vite.config.js:7` | Sim | central/frontend/README.md:23 | Configuração unificada; ver comentários do exemplo |
| `BASE_URL` | `central/frontend/src/BrandMark.jsx:5` | Não | Variável do sistema/Vite | Fornecida pela plataforma |
| `COOKIE_SECURE` | `central/backend/src/app.js:222` | Sim | central/backend/README.md:8 | Configuração unificada; ver comentários do exemplo |
| `DATABASE_URL` | `central/backend/scripts/verify-postgres.js:27` | Sim | central/backend/README.md:32 | Configuração unificada; ver comentários do exemplo |
| `DEMO_PASSWORD` | `central/backend/src/index.js:38` | Sim | central/backend/README.md:87 | Configuração unificada; ver comentários do exemplo |
| `DRONE_COMPONENT_ID` | `central/backend/scripts/probe-drone.js:3` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `DRONE_ENABLED` | `central/backend/src/index.js:39` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `DRONE_ENDPOINT` | `central/backend/scripts/probe-drone.js:2` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `DRONE_EXECUTION_ENABLED` | `central/backend/scripts/start-demo.js:6` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `DRONE_PROBE_MS` | `central/backend/scripts/probe-drone.js:4` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `DRONE_SYSTEM_ID` | `central/backend/scripts/probe-drone.js:3` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `DRONE_TT_TOKEN_SHA256` | `central/backend/scripts/tt-gps-https.js:10` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `GUARDIAN_DEMO_RESTORE_FILE` | `central/backend/src/index.js:23` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `GUARDIAN_DOCKER_DATABASE` | `central/backend/src/store.js:25` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `HOST` | `central/backend/src/gpsProxyTarget.js:3` | Sim | central/backend/README.md:41 | Configuração unificada; ver comentários do exemplo |
| `PORT` | `central/backend/src/gpsProxyTarget.js:5` | Sim | central/backend/README.md:42 | Configuração unificada; ver comentários do exemplo |
| `POSTGRES_TEST_URL` | `central/backend/scripts/verify-drone-gps-postgres.js:5` | Sim | central/backend/README.md:97 | Configuração unificada; ver comentários do exemplo |
| `STORAGE` | `central/backend/scripts/create-user.js:26` | Sim | central/backend/README.md:6 | Configuração unificada; ver comentários do exemplo |
| `TELLO_BIND` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_ENABLED` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_FFMPEG` | `central/backend/src/index.js:41` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_FLIGHT_ENABLED` | `central/backend/scripts/start-demo.js:5` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_HOST` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_KEEPALIVE_COMMAND` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_LOCAL_PORT` | `central/backend/scripts/probe-tello.js:9` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_MOVE_STEP_CM` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_RELAY_TOKEN` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_ROUTER_MODE` | `central/backend/src/index.js:40` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_VIDEO_ENABLED` | `central/backend/src/index.js:41` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TELLO_VIDEO_PORT` | `central/backend/src/index.js:41` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TTN_API_KEY` | `central/backend/src/ttnDownlink.js:6` | Sim | central/backend/README.md:141 | Configuração unificada; ver comentários do exemplo |
| `TTN_APPLICATION_ID` | `central/backend/src/ttnDownlink.js:5` | Sim | central/backend/README.md:135 | Configuração unificada; ver comentários do exemplo |
| `TTN_BASE_URL` | `central/backend/src/ttnDownlink.js:4` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TTN_MQTT_API_KEY` | `central/backend/src/ttnMqtt.js:28` | Sim | central/backend/README.md:135 | Configuração unificada; ver comentários do exemplo |
| `TTN_MQTT_ENABLED` | `central/backend/src/ttnMqtt.js:22` | Sim | central/backend/README.md:135 | Configuração unificada; ver comentários do exemplo |
| `TTN_MQTT_URL` | `central/backend/src/ttnMqtt.js:29` | Sim | central/backend/README.md:135 | Configuração unificada; ver comentários do exemplo |
| `TT_HTTPS_HOST` | `central/backend/scripts/tt-gps-https.js:9` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TT_HTTPS_PORT` | `central/backend/scripts/tt-gps-https.js:47` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TT_TLS_CERT` | `central/backend/scripts/tt-gps-https.js:42` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `TT_TLS_KEY` | `central/backend/scripts/tt-gps-https.js:41` | Sim | No exemplo | Configuração unificada; ver comentários do exemplo |
| `USERPROFILE` | `central/backend/src/sitlControl.js:11` | Não | Variável do sistema/Vite | Fornecida pela plataforma |
| `WEARABLE_ASSOCIATION_RADIUS_M` | `central/backend/src/index.js:15` | Sim | central/backend/README.md:43 | Configuração unificada; ver comentários do exemplo |
| `WEB_ORIGINS` | `central/backend/src/app.js:94` | Sim | central/backend/README.md:8 | Configuração unificada; ver comentários do exemplo |

## Antes e depois aprovado

Antes: backend/.env + backend/.env.drone-tt selecionado automaticamente, scripts dependentes de outros perfis ausentes, sem exemplo backend, runbook eliminado e material TLS local no índice.
Depois: backend/.env único, backend/.env.example público, backup antigo intacto e inativo, drone integrado, -Demo com override, runbook restaurado, TLS fora do índice e Recharts removido. A estrutura de pastas de código fica igual. Não se criou central/experimental/drones/ nem se exigiu flag para selecionar o drone.

## Plano faseado atualizado

1. Fase 1 autorizada: configuração, lançador e scripts, exemplos, Gitignore/TLS, dependência sem uso, documentação e este relatório.
2. Fase 2 não autorizada/executada: eventual agrupamento interno de HTTP, realtime, domínio e componentes poderá ser revisto posteriormente. O drone permanece parte do dashboard; não mover para área experimental.
3. Validação: backend npm run check e npm test; frontend npm test e npm run build. Ensaios de integração posteriores: lançador -Demo, PostgreSQL com persistência após reinício, MQTT/TTN e reconexão WebSocket; RESET_NORMAL apenas num wearable de ensaio. Não se enviaram comandos físicos de voo nesta fase.

## Restrições preservadas

Não se alteraram engine.js, app.js, store.js nem WearableDashboard.jsx. Não se alteraram as restrições de SITL. Nenhum material TLS local foi apagado. Credenciais locais não foram incluídas neste relatório.

## Resultados de validação da Fase 1

- Backend `npm run check`: passou, 55 ficheiros JavaScript.
- Backend `npm test`: passou, 169 testes, zero falhas/ignorados.
- Frontend `npm test`: passou, 124 testes, zero falhas/ignorados.
- Frontend `npm run build`: passou; aviso Vite de bundle superior a 500 kB após minificação. Sem alteração de divisão de código nesta fase.
- `iniciar-dashboard.ps1 -ValidateOnly -Demo`: passou sem iniciar serviços; aviso de IP GPS configurado ausente nas interfaces locais, omitindo apenas o proxy HTTPS.
- `git diff --check`: sem erros. Os dois artefactos TLS aparecem como remoções staged do índice; ambos continuam presentes no disco e ignorados. O runbook está restaurado e modificado para o `.env` único. Novos ficheiros: exemplo backend, runner demo e este relatório. Não foi criado commit.
- Os quatro ficheiros de negócio protegidos não têm alterações. Os `.env` reais continuam ignorados. Não há conflitos de chaves pendentes. Não se executou ensaio com PostgreSQL real, TTN real ou voo; os testes de integração ao vivo continuam no plano de validação posterior.
