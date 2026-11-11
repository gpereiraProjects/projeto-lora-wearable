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

Copiar `.env.example` para `.env`, ajustar a configuração e executar `npm run dev`. `npm start` executa sem watch. PostgreSQL: `localhost:55432`.

O `compose.yaml` mantém o nome de projeto `lora-guardian` e o volume persistente anterior. `npm run db:down` para os contentores sem apagar os dados. O modo demo não exige Docker.

## Organização

```text
backend/
├── src/
│   ├── index.js          # Arranque e ciclo do simulador
│   ├── app.js            # API HTTP, permissões e WebSocket
│   ├── auth.js           # Contas e sessões
│   ├── engine.js         # Dispositivos, trabalhos, simulador e alertas
│   ├── adapters.js       # Descodificação e identidade dos uplinks
│   ├── store.js          # PostgreSQL
│   ├── domain/contracts.js  # Validação dos dados com Zod
│   └── *.test.js         # Testes do sistema
├── scripts/              # Verificações de sintaxe e persistência
├── docs/                 # Documentação e apresentação original
├── compose.yaml
├── .env.example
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

Percurso previsto: **dispositivo → SenseCAP M2 EU868 → The Things Stack Sandbox → API → dashboard**. A configuração do gateway cabe à restante equipa.

O webhook normalizado e o adaptador ChirpStack anteriores são mantidos. O formato nativo The Things Stack, o subscritor MQTT, o firmware e os downlinks reais ainda precisam de integração. Ver [docs/integracao.md](docs/integracao.md).

Identificação real por DevEUI registado. O simulador não inventa leituras para dispositivos reais. GPS exclusivamente do dispositivo. «Estou bem» regista uma resposta, mas só o operador encerra o incidente. Limiares experimentais, a calibrar no hardware. Sem email/SMS, notificações push ou controlo de voo Tello.

A API escuta em `127.0.0.1`, usa cookies HttpOnly/SameSite e limita os dados de cada técnico. Não expor com credenciais de demonstração.

## GitHub

Incluir `backend` e `frontend` no mesmo repositório. Cada pasta tem `package.json`, `package-lock.json` e `.gitignore`. Não enviar `node_modules`, `.env`, logs ou builds. `.env.example` e `.env.demo` contêm apenas configuração pública de demonstração. Não há configuração necessária na raiz `PROJETO`.
