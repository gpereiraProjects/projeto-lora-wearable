# LoRa Guardian — frontend

Dashboard em **React + Vite + JavaScript**, com componentes `.jsx`, Tailwind CSS, Recharts e mapas Leaflet/OpenStreetMap. Sem TypeScript, npm workspaces ou dependência de uma pasta partilhada.

## Executar

Requer Node.js 22.12+ e npm. Iniciar primeiro a API conforme `../backend/README.md`. Num segundo terminal, nesta pasta:

```sh
npm ci
npm run dev
```

Abrir http://localhost:5173. O Vite encaminha `/api` e `/ws` para `http://127.0.0.1:3001`. Cookies e WebSocket usam o mesmo endereço do dashboard.

Para mudar o destino, copiar `.env.example` para `.env.local`, definir `API_PROXY_TARGET` e reiniciar o Vite. Não colocar segredos ou palavras-passe no frontend.

## Organização

O operador entra no dashboard do wearable com seletor **Simulação / Real**. O modo Real apresenta os eventos FPort 3 recebidos pela ligação MQTT do backend à TTN; não cria leituras quando não há uplinks. Mensagens antigas não aparecem como medições deste firmware. O modo Simulação utiliza os mesmos tipos e campos, sempre identificados como fictícios. Há vista de contacto, mapa, BPM válido, emergências abertas, histórico e cancelamentos auditáveis. A interface de trabalhos e drone anterior continua no código, mas não é a vista ativa do operador nesta etapa.

## Receber dados reais da TTN por MQTT

O MQTT é um protocolo de publicação e subscrição. Depois de receber um uplink do wearable, a TTN publica um envelope JSON no tópico da aplicação. O **backend** mantém uma ligação de saída cifrada à TTN, subscreve `v3/grupo4-pratica2@ttn/devices/+/up` e recebe as mensagens à medida que chegam. O `+` inclui todos os dispositivos da aplicação; o backend associa cada mensagem ao wearable registado através do **DevEUI nos metadados da TTN**. O dashboard recebe as atualizações do backend pelo WebSocket local; o navegador não se liga à TTN e nunca recebe a chave MQTT.

1. Na consola TTN, abrir a aplicação `grupo4-pratica2` → **Integrations → MQTT**, confirmar o endereço do servidor e criar/copiar uma chave de API para receber tráfego da aplicação. Registar o DevEUI de `lilygo-teste` num dispositivo **Real** do dashboard. Se a aplicação tiver outros dispositivos, associar também os respetivos DevEUIs.
2. Copiar `../backend/.env.example` para `../backend/.env`. Definir `TTN_MQTT_ENABLED=true`, `TTN_MQTT_API_KEY=<chave criada>` e confirmar `TTN_APPLICATION_ID=grupo4-pratica2` e `TTN_MQTT_URL=mqtts://eu1.cloud.thethings.network:8883`. O backend constrói o utilizador MQTT `grupo4-pratica2@ttn` a partir do ID da aplicação. Se a aplicação estiver noutra região, usar o endereço indicado na consola TTN. Guardar `.env` apenas no backend, fora do Git.
3. Iniciar a API e o frontend conforme as secções **Executar** dos respetivos READMEs. Para uma sessão local sem PostgreSQL, o script `../iniciar-dashboard.ps1` também funciona: usa armazenamento em memória e carrega as credenciais MQTT de `../backend/.env`. Selecionar **Real** no dashboard e produzir um uplink FPort 3 no dispositivo.

O backend aceita apenas FPort 3, versão 1, 24 bytes, e valida os campos antes de atualizar o estado. Emergências e cancelamentos repetidos são deduplicados por dispositivo, tipo e `event_id`; `heartbeat` atualiza o contacto. A hora de receção `received_at` e a hora GPS do evento são mantidas separadas. BPM e coordenadas aparecem apenas quando as flags de validade o permitem. A ação `RESET_NORMAL`, quando usada, continua a enviar o downlink pela API HTTPS da TTN e exige `TTN_API_KEY` própria; uma ligação MQTT só para uplinks não a substitui.

**Porquê MQTT em vez de webhook?** A central corre localmente e não tem endpoint público. Com MQTT, é a central que abre uma ligação de saída para a TTN através de TLS; não é necessário publicar a API local na Internet nem configurar um túnel HTTPS. Um webhook faria a TTN enviar pedidos HTTP para um endereço público alcançável. A chave de API continua a ser necessária: autentica a ligação MQTT, não é um método de transporte alternativo. A TTN disponibiliza MQTT 3.1.1 com QoS 0; se a central estiver desligada, uplinks desse período podem não chegar ao dashboard. Por isso, o último contacto e o limiar configurável de contacto em falta continuam importantes. O backend recebe os uplinks apenas por MQTT.

Esta integração está implementada e coberta por testes locais com mensagens sintéticas. Ainda não há uplinks FPort 3 observados do novo firmware na LILYGO; os quatro uplinks históricos de versões anteriores não validam este percurso. Consultar [MQTT Server da The Things Stack](https://www.thethingsindustries.com/docs/integrations/other-integrations/mqtt/) e [portas de rede](https://www.thethingsindustries.com/docs/reference/networking/).

```text
frontend/
├── src/
│   ├── main.jsx                  # Aplicação React e navegação
│   ├── WearableDashboard.jsx     # Vista ativa do operador
│   ├── WearableMap.jsx           # Mapa do wearable
│   ├── client.js                 # Pedidos à API e WebSocket
│   ├── domain.js                 # Rótulos e modelo de apresentação GPS
│   ├── DeviceMap.jsx             # Mapas geral e individual
│   ├── DeviceManagement.jsx      # Registo, DevEUI e atribuições
│   ├── PositionDetails.jsx       # GPS e ligação Google Maps
│   ├── AlertModal.jsx            # Aviso visual
│   ├── alertNotifications.js     # Fila e prioridade dos avisos
│   ├── alertNotifications.test.js
│   └── style.css                 # Responsivo, dark e light
├── index.html
├── vite.config.js
└── package.json
```

A vista ativa do operador inclui resumo, dispositivos, monitorização, incidentes, histórico e simulador do wearable. As páginas anteriores de técnicos, trabalhos e drone permanecem no código, mas não estão montadas nesta vista. A área do técnico continua acessível pelo telemóvel e permite registar o trabalho; a localização provém apenas do GPS do dispositivo.

## Build e testes

```sh
npm run build
npm test
npm run preview
```

`dist/` é gerada pelo build e fica fora do GitHub. O preview serve para verificar o build na porta 4173 e usa o mesmo proxy da API. No alojamento definitivo, encaminhar `/api` e `/ws` para o backend. Os ficheiros estáticos sozinhos não executam a API.

## Mapas e incidentes

O mapa geral mostra os dispositivos com posição conhecida; a lista inclui os que não têm GPS. A monitorização acompanha o escolhido. Posições antigas ou sem comunicação ficam identificadas. Alertas, emergências e dados simulados são distinguidos visualmente.

O fundo OpenStreetMap requer Internet e mantém a atribuição. A ligação «Abrir no Google Maps» pertence à interface anterior e não aparece na vista ativa do wearable. Sem localização pelo telemóvel ou despacho automático de drones.

A vista ativa apresenta incidentes abertos e permite ao operador assumir e encerrar cada um com resultado registado. O antigo modal de alertas permanece na interface anterior, fora desta vista. As contas de demonstração estão no [README do backend](../backend/README.md). A API controla permissões e valida os dados em `../backend/src/domain/contracts.js`.
