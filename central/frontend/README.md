# LoRa Guardian — frontend

## Arranque principal e configuração única

Na raiz do projeto, executar `.\central\iniciar-dashboard.ps1`; acrescentar `-Demo` para forçar apenas `STORAGE=memory`, sem `.env.demo`. O drone integra o dashboard e segue a configuração de `central/backend/.env`, tal como TTN, SITL, Tello e HTTPS. Num checkout novo, copiar `central/backend/.env.example` para `.env` nesse diretório, sem sobrescrever configuração existente.

O lançador dá precedência ao `.env` sobre o ambiente herdado; os overrides de armazenamento, endereço local e proxy são aplicados depois. As flags de voo omitidas ficam desativadas. `COOKIE_SECURE` controla cookies HTTPS e `WEB_ORIGINS` as origens autorizadas. Hash GPS, hotspot ou TLS indisponíveis impedem apenas o proxy HTTPS, com avisos. As restrições do SITL mantêm-se. Não são necessários flags de seleção de perfil drone.

Dashboard em **React + Vite + JavaScript**, com Tailwind CSS e mapas Leaflet/OpenStreetMap.

## Executar

Requer Node.js 22.12+ e npm. Iniciar primeiro a API conforme `../backend/README.md`. Num segundo terminal, nesta pasta:

```sh
npm ci
npm run dev
```

Abrir http://localhost:5173. O Vite encaminha `/api` e `/ws` para `http://127.0.0.1:3001`. Cookies e WebSocket usam o mesmo endereço do dashboard.

No arranque integrado o lançador define o proxy; apenas para arranque manual, copiar `.env.example` para `.env.local`, definir `API_PROXY_TARGET` e reiniciar o Vite. Não colocar segredos ou palavras-passe no frontend.

Os rótulos **Atribuições a confirmar** e associação pendente designam a escolha operacional do wearable em caso de empate ou ausência de candidato; não assinalam implementação inacabada.

## Área do operador

| Secção | O que podes fazer |
| --- | --- |
| **Visão geral** | Ver contacto, posições e incidentes. Selecionar um wearable no mapa para abrir a monitorização. |
| **Dispositivos** | Registar ou eliminar wearables, configurar a identidade na TTN e ajustar o limiar de contacto. Com **Real** ou **Ambos**, consultar o **Diagnóstico TTN** e abrir **Log MQTT** para pesquisar por dispositivo TTN ou DevEUI e filtrar mensagens pelo resultado. |
| **Monitorização** | Consultar os últimos BPM e GPS válidos, a hora de receção e os eventos de um wearable. |
| **Trabalhos** | Acompanhar prazos e atribuições. Em caso de empate, abrir **Atribuições a confirmar** para consultar as posições e escolher o wearable do técnico. Adicionar opções em **Tipos de trabalho**. |
| **Técnicos** | Consultar os técnicos registados, criar contas com **+ Técnico** e eliminar contas. Cada conta nova tem nome, email e palavra-passe de pelo menos 12 caracteres. |
| **Incidentes** | Assumir e encerrar emergências e alertas de atraso. Numa emergência real, pedir `RESET_NORMAL` depois de assumir o incidente. |
| **Drone** | Consultar o ArduPilot SITL e o GPS do ESP32 RoboMaster TT. Na consola do Tello, testar o SDK, consultar o estado e a bateria, operar o vídeo e usar os comandos que o backend autorizar. [Runbook do drone](../RUNBOOK-DRONE.md) |
| **Histórico** | Consultar cancelamentos auditáveis, incidentes encerrados e trabalhos terminados. |
| **Simulador** | Durante um ensaio, pesquisa wearables por nome ou ID e permite forçar medições, emergências ou falhas. |

Os filtros **Real**, **Simulação** e **Ambos** controlam os dados apresentados. A secção **Drone** mantém-se disponível com qualquer filtro. O estado da ligação em tempo real aparece no cabeçalho. Se a ligação cair, a interface conserva os últimos dados recebidos e avisa que podem estar desatualizados.

### Simulação empresarial

No cabeçalho, **Iniciar Simulação** cria entre 50 e 200 trabalhos fictícios, cada um com um técnico, um wearable e um cenário. Em **Simulação** ou **Ambos**, acompanha os resultados e os incidentes identificados como simulados. **Terminar Simulação** gera e descarrega um Excel com as métricas, os trabalhos, a telemetria, o histórico de incidentes e as ações do operador. Na mesma operação, a central apaga os dados operacionais desse ensaio. Podes voltar a descarregar o último Excel na **Visão geral**. [Regras do simulador](../backend/README.md#dashboard-e-simulador-fport-3)

Durante o ensaio, abre **Simulador** e expande um dos wearables criados pela simulação. Podes forçar SOS manual, queda, alteração cardíaca ou ambas as causas e registar cancelamentos. Para simular falhas, altera a disponibilidade do GPS, ECG ou acelerómetro e guarda. Envia um heartbeat para observar imediatamente os efeitos do GPS e do ECG. Podes também interromper os heartbeats periódicos ou reiniciar o wearable para sair de uma emergência simulada.

## Área do técnico

Escolhe o tipo de trabalho no catálogo, indica o local e a duração e marca o ponto no mapa ou introduz latitude e longitude. A origem do wearable é **Real** por defeito. Escolhe **Simulação** para um ensaio com wearables simulados. É possível começar o trabalho com a associação ainda pendente.

Durante o trabalho, consulta a contagem decrescente, o histórico e o estado da associação. O mapa mostra o ponto marcado até existir uma posição GPS do wearable. Podes prolongar, mudar o tipo de trabalho ou terminar a sessão pelos controlos da área do técnico. O operador recebe um alerta de atraso quando o prazo é ultrapassado, mesmo que a associação esteja pendente.

### Ações guardadas quando a ligação falha

O técnico tem uma ação de trabalho guardada no navegador por identidade (`main.jsx` e `utils/pendingWork.js`). A interface tenta sincronizar ao recuperar a ligação, reconhece uma operação já aplicada pelo seu ID e exige revisão/reaplicação explícita quando a versão remota mudou. Permite consultar a central, tentar novamente ou descartar com confirmação. Uma ação guardada não equivale a uma alteração confirmada no servidor; a cobertura está em `utils/pendingWork.test.js`.

## Receber dados reais da TTN por MQTT

O MQTT é um protocolo de publicação e subscrição. Depois de receber um uplink do wearable, a TTN publica um envelope JSON no tópico da aplicação. O **backend** mantém uma ligação de saída cifrada à TTN, subscreve `v3/grupo4-pratica2@ttn/devices/+/up` e recebe as mensagens à medida que chegam. O `+` inclui todos os dispositivos da aplicação; o backend associa cada mensagem ao wearable registado através do **DevEUI nos metadados da TTN**. O dashboard recebe as atualizações do backend pelo WebSocket local; o navegador não se liga à TTN e nunca recebe a chave MQTT.

1. Na consola TTN, abrir a aplicação `grupo4-pratica2` → **Integrations → MQTT**, confirmar o endereço e obter uma chave para receber tráfego da aplicação. No dashboard, selecionar **Real** ou **Ambos** e abrir **Dispositivos**. Em **Registar dispositivo**, indicar o ID interno, o nome e o DevEUI de cada wearable real.
2. Criar ou editar `../backend/.env`. Definir `TTN_MQTT_ENABLED=true`, `TTN_MQTT_API_KEY=<chave criada>`, `TTN_APPLICATION_ID=grupo4-pratica2` e `TTN_MQTT_URL=mqtts://eu1.cloud.thethings.network:8883`. O backend constrói o utilizador MQTT `grupo4-pratica2@ttn` a partir do ID da aplicação. Se a aplicação estiver noutra região, usar o endereço indicado na consola TTN. Guardar `.env` apenas no backend, fora do Git.
3. Iniciar o dashboard com o [script de arranque](../README.md#arranque-com-o-docker). A opção `-Demo` usa armazenamento em memória e carrega as credenciais MQTT de `../backend/.env`. Selecionar **Real** no dashboard e produzir um uplink FPort 3 no dispositivo.

O backend aceita apenas FPort 3, versão 1, 24 bytes, e valida os campos antes de atualizar o estado. Emergências e cancelamentos repetidos são deduplicados por dispositivo, tipo e `event_id`; `heartbeat` atualiza o contacto. A hora de receção `received_at` e a hora GPS do evento são mantidas separadas. BPM e coordenadas aparecem apenas quando as flags de validade o permitem. A ação `RESET_NORMAL`, quando usada, continua a enviar o downlink pela API HTTPS da TTN e exige `TTN_API_KEY` própria; uma ligação MQTT só para uplinks não a substitui.

**Porquê MQTT em vez de webhook?** A central corre localmente e não tem endpoint público. Com MQTT, é a central que abre uma ligação de saída para a TTN através de TLS; não é necessário publicar a API local na Internet nem configurar um túnel HTTPS. Um webhook faria a TTN enviar pedidos HTTP para um endereço público alcançável. A chave de API continua a ser necessária: autentica a ligação MQTT, não é um método de transporte alternativo. A TTN disponibiliza MQTT 3.1.1 com QoS 0; se a central estiver desligada, uplinks desse período podem não chegar ao dashboard. Por isso, o último contacto e o limiar configurável de contacto em falta continuam importantes. O backend recebe os uplinks apenas por MQTT.

O ensaio de 24 de novembro mostrou FPort 3 em **Live data** da TTN. O grupo reportou receção de dados no dashboard depois de associar o DevEUI. O pedido no dashboard, o enfileiramento HTTPS e o tratamento do tipo 5 estão implementados e cobertos por testes de contrato/API. O grupo confirmou a validação funcional/física do percurso integrado LoRaWAN/TTN, incluindo uplink com fix GPS e reposição completa pelo dashboard, com retorno da confirmação do wearable. [Validação](../../docs/validation.md) · [RESET_NORMAL](../backend/TTN_DOWNLINK.md)

```text
frontend/
├── src/
│   ├── components/
│   │   ├── BrandMark.jsx
│   │   ├── CustomSelect.jsx
│   │   ├── DatePickerField.jsx
│   │   ├── FieldPopover.jsx
│   │   ├── OperatorActionFeedback.jsx
│   │   ├── RecordWindowControls.jsx
│   │   ├── SourceBadge.jsx
│   │   ├── TtnDiagnostics.jsx
│   │   ├── WearableMap.jsx
│   │   ├── WorkLocationPicker.jsx
│   │   ├── WorkMap.jsx
│   │   ├── WorkSelect.jsx
│   │   └── customFields.test.js
│   ├── drones/
│   │   ├── TelloMissionPanel.jsx
│   │   ├── TelloMissionPanel.test.js
│   │   ├── dispatchReadiness.js
│   │   ├── dispatchReadiness.test.js
│   │   ├── gpsDrone.js
│   │   ├── gpsDrone.test.js
│   │   ├── manualDronePosition.js
│   │   ├── manualDronePosition.test.js
│   │   ├── missionTracking.js
│   │   ├── missionTracking.test.js
│   │   ├── telloControl.js
│   │   └── telloControl.test.js
│   ├── hooks/
│   │   └── useOperatorList.js
│   ├── pages/
│   │   ├── operator/
│   │   │   ├── OperatorDevices.jsx
│   │   │   ├── OperatorOverview.jsx
│   │   │   ├── OperatorTechnicians.jsx
│   │   │   ├── WearableDashboard.jsx
│   │   │   ├── WearableWorkPanel.jsx
│   │   │   ├── operatorPolish.test.js
│   │   │   └── wearableInspection.test.js
│   │   ├── technician/
│   │   │   ├── TechnicianWork.jsx
│   │   │   └── TechnicianWork.test.js
│   │   └── Login.jsx
│   ├── services/
│   │   ├── client.js
│   │   ├── client.test.js
│   │   └── enterpriseSimulation.js
│   ├── styles/
│   │   ├── Login.css
│   │   ├── OperatorDashboard.css
│   │   ├── TechnicianWork.css
│   │   ├── design-v2.css
│   │   ├── designSystem.test.js
│   │   └── style.css
│   ├── utils/
│   │   ├── alertNotifications.js
│   │   ├── alertNotifications.test.js
│   │   ├── devEui.js
│   │   ├── devEui.test.js
│   │   ├── domain.js
│   │   ├── eventLabels.js
│   │   ├── fieldUtils.js
│   │   ├── fieldUtils.test.js
│   │   ├── incidentPriority.js
│   │   ├── incidentPriority.test.js
│   │   ├── incidentTriage.js
│   │   ├── incidentTriage.test.js
│   │   ├── mapViewport.js
│   │   ├── mapViewport.test.js
│   │   ├── mapWheelZoom.js
│   │   ├── operatorActions.js
│   │   ├── operatorActions.test.js
│   │   ├── operatorPresentation.js
│   │   ├── operatorPresentation.test.js
│   │   ├── operatorView.js
│   │   ├── operatorView.test.js
│   │   ├── overviewTelemetry.js
│   │   ├── overviewTelemetry.test.js
│   │   ├── pendingWork.js
│   │   ├── pendingWork.test.js
│   │   ├── recordWindow.js
│   │   ├── recordWindow.test.js
│   │   ├── technicianPresentation.js
│   │   ├── technicianValidation.js
│   │   ├── technicianValidation.test.js
│   │   ├── ttnIdentity.js
│   │   ├── ttnIdentity.test.js
│   │   ├── work.js
│   │   └── work.test.js
│   └── main.jsx
├── public/
├── .env.example
├── .gitignore
├── README.md
├── index.html
├── package-lock.json
├── package.json
└── vite.config.js
```

## Build e testes

```sh
npm run build
npm test
npm run preview
```

`dist/` é gerada pelo build e fica fora do Git. Para usar `npm run preview` depois de limpar a pasta, gerar primeiro o build. O preview escuta na porta 4173 e usa o proxy da API. No alojamento definitivo, encaminhar `/api` e `/ws` para o backend.

## Mapas e incidentes

Na consola Tello, uma posição selecionada manualmente é local à interface, identificada como manual e usada apenas quando não existe fix GNSS recente. Nunca é gravada como telemetria de hardware nem torna o GPS recente; um fix real limpa essa seleção (`drones/manualDronePosition.js` e respetivos testes).

O mapa geral mostra os dispositivos com posição conhecida e identifica posições desatualizadas. Na lista também aparecem os dispositivos sem GPS. Ao passar o cursor sobre os mapas do operador e do técnico, a roda do rato controla o zoom.

O fundo OpenStreetMap requer Internet e mantém a atribuição. O painel ArduPilot mostra **Ver no Google Maps** quando recebe posição válida e recente. As contas de demonstração estão no [README do backend](../backend/README.md#contas-de-demonstração).
