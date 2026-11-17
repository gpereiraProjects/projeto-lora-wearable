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

O operador entra no dashboard do wearable com seletor **Simulação / Real**. O modo Real só apresenta eventos do contrato FPort 3 e fica a aguardar uplinks até existir integração TTN; mensagens antigas não aparecem como medições deste firmware. O modo Simulação utiliza os mesmos tipos e campos, sempre identificados como fictícios. Há vista de contacto, mapa, BPM válido, emergências abertas, histórico e cancelamentos auditáveis. A interface de trabalhos e drone anterior continua no código, mas não é a vista ativa do operador nesta etapa.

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
