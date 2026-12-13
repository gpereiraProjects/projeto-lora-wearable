# LoRa Guardian

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Operador: acompanha emergências, posições e estado dos wearables; gere dispositivos, técnicos e trabalhos na central.
- Técnico: inicia e acompanha o seu trabalho, incluindo associação do wearable e resposta a pedidos de confirmação.
- Prioridade confirmada em 2026-12-04: operador no computador, com emergências, mapa e estado dos wearables em primeiro plano na Visão Geral. Os percursos móveis continuam a ser necessários.

## Product Purpose

Monitorizar a segurança de trabalhadores através de wearables LoRaWAN, tornar os incidentes identificáveis e permitir ao operador acompanhar a resposta. A central recebe telemetria e suporta dados reais e simulação explicitamente identificados.

## Operating Context

O backend recebe uplinks da TTN por MQTT. O navegador recebe atualizações da central por WebSocket. A ligação do navegador à central não comprova ligação MQTT nem contacto recente com cada wearable.

O heartbeat nominal do wearable é de um minuto no perfil de demonstração e de cinco minutos no perfil de produção. O dashboard apresenta a última informação recebida. GPS, BPM e contacto podem ter disponibilidade e atualidade diferentes.

## Capabilities and Constraints

- Aplicação existente: React, Vite, Tailwind CSS, Lucide e Leaflet; backend Node.js.
- Autenticação com perfis de operador e técnico; temas claro e escuro já existentes.
- Visão Geral atual: emergências abertas, alertas de atraso, quantidade de wearables, wearables sem contacto, próxima resposta, mapa e atividade recente.
- Filtros de origem Real, Simulação e Ambos; a origem não é um estado de saúde.
- Dispositivos, técnicos, trabalhos, incidentes, histórico, diagnóstico e percursos experimentais de drone fazem parte da aplicação existente.
- A apresentação de emergência acompanha o estado real do backend. Resolver um incidente e confirmar o regresso do wearable ao normal não devem ser confundidos.
- A Fase 1 foi autorizada após aprovação da v2: base de design, Login, shell do operador e Visão Geral. As Fases 2–5 migraram as restantes secções, preservando o conteúdo e os fluxos; a aplicação usa agora exclusivamente tokens v2.

A sincronização offline do técnico já conserva uma ação local com reconciliação de operação/versão. O wearable usa V2.1a ativo (60 árvores, 18 features, 200 amostras, passo 25, guarda 55–140, limiar 0,50 e duas janelas), com trace 0. Os ensaios físicos de sombra/ativo foram reportados pelo grupo; resultados e limites estão em [validação](docs/validation.md).

## Brand Commitments

Nome LoRa Guardian; manter o ativo de marca existente em `central/frontend/public/loraguardian.png`. O pedido estabelece um centro de comando/telemetria profissional, preciso, limpo e moderno, com foco operacional. Texto em português de Portugal.

## Evidence on Hand

Fontes atuais: `README.md`, `central/README.md`, `central/frontend/package.json`, `central/frontend/src/main.jsx`, `central/frontend/src/styles/style.css`, `central/frontend/src/pages/Login.jsx`, `central/frontend/src/styles/Login.css`, `central/frontend/src/pages/operator/OperatorOverview.jsx`, `central/frontend/src/styles/OperatorDashboard.css`, `central/frontend/src/components/SourceBadge.jsx`, `central/frontend/src/components/WearableMap.jsx`, `central/frontend/src/services/client.js` e `central/frontend/src/components/BrandMark.jsx`.

O refinamento da Fase 1 usa Plus Jakarta Sans variável 200–800 na interface e IBM Plex Mono 400/500 apenas no DevEUI e nas coordenadas GPS, alojadas localmente com licença SIL OFL. Os ativos antigos IBM Plex Sans e Inter foram removidos no fecho da Fase 5. As amostras visuais de preparação usam dados ilustrativos, nunca medições ou alarmes de produção.

## Product Principles

1. A urgência determina a hierarquia de leitura.
2. Separar gravidade, origem e atualidade dos dados.
3. Preservar fluxos e significados durante a mudança visual.
4. Mostrar indisponibilidade e incerteza de forma explícita.
5. Manter a informação operacional acessível nos dois temas e em ecrãs pequenos.

## Approved Decisions and Validation Limits

A direção v2 «Precisão Suíça / Telemetria de Engenharia» foi aprovada em 2026-12-05. A Fase 1 cobre base de tokens, Login, shell do operador e Visão Geral. As restantes secções foram migradas nas Fases 2–4 e o legado foi removido na Fase 5. A proposta HTML foi eliminada por autorização do utilizador; o histórico Git conserva o arquivo. A aplicação usa exclusivamente os dados disponibilizados pela central.
