---
name: LoRa Guardian — Telemetria de Engenharia
description: Sistema visual v2 implementado em Login, operador e técnico, Fases 1–5 concluídas; dezembro de 2026.
colors:
  light-canvas: "#F4F3EF"
  light-panel: "#FFFFFF"
  light-elevated: "#EAE8E1"
  light-divider: "#D5D4CE"
  light-text: "#121212"
  light-secondary: "#52524E"
  light-action: "#121212"
  light-on-action: "#FFFFFF"
  light-emergency: "#C8281B"
  light-warning: "#AA4105"
  light-confirmed: "#067647"
  dark-canvas: "#111112"
  dark-panel: "#18181A"
  dark-elevated: "#222225"
  dark-divider: "#2E2E32"
  dark-structure: "#4A4A50"
  dark-text: "#F2F2F0"
  dark-secondary: "#B0B0AA"
  dark-action: "#F2F2F0"
  dark-on-action: "#111112"
  dark-emergency: "#FF6257"
  dark-warning: "#F79009"
  dark-confirmed: "#32D583"
typography:
  heading:
    fontFamily: "Plus Jakarta Sans, Arial, sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Plus Jakarta Sans, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Plus Jakarta Sans, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
  counter:
    fontFamily: "Plus Jakarta Sans, Arial, sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1.1
  identifier:
    fontFamily: "IBM Plex Mono, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "6px"
  panel: "8px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  block: "20px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"
---

# LoRa Guardian — sistema visual v2

## Estado final

As Fases 1 a 5 da implementação estão concluídas. Login, shell e todas as secções do operador, assim como iniciar trabalho, tarefa ativa e sincronização offline do técnico, usam o mesmo sistema visual. A Fase 5 removeu os tokens v1, aliases de compatibilidade, o componente `Office` inacessível, os seus componentes exclusivos e os estilos sem consumidores. O layout aprovado, os dados e os fluxos operacionais são preservados.

`design-v2.css` é a única fonte de valores de cor da aplicação. Os restantes estilos e os marcadores Leaflet usam tokens `--lg-*` diretamente. Não existem definições ou referências a `--bg`, `--panel`, `--soft`, `--line`, `--text`, `--sub`, `--accent` nem às antigas variantes `--operator-*`/`--alert-*`.

A proposta `docs/design-proposal.html` foi eliminada por autorização do utilizador. O histórico Git conserva as versões anteriores; o presente documento e o código são a referência do resultado final.

## Paleta e temas

| Papel | Claro | Escuro |
| --- | --- | --- |
| Canvas `--lg-canvas` | `#F4F3EF` | `#111112` |
| Painel `--lg-panel` | `#FFFFFF` | `#18181A` |
| Elevado `--lg-raised` | `#EAE8E1` | `#222225` |
| Divisória decorativa `--lg-divider` | `#D5D4CE` | `#2E2E32` |
| Estrutura `--lg-structure` | `#121212` | `#4A4A50` |
| Texto `--lg-ink` | `#121212` | `#F2F2F0` |
| Texto secundário / borda de controlo `--lg-secondary` | `#52524E` | `#B0B0AA` |
| Ação / texto da ação | `#121212` / `#FFFFFF` | `#F2F2F0` / `#111112` |
| Emergência ativa / destruição `--lg-emergency` | `#C8281B` | `#FF6257` |
| Aviso / pendente `--lg-warning` | `#AA4105` | `#F79009` |
| Contacto confirmado `--lg-confirmed` | `#067647` | `#32D583` |

As cores semânticas de texto foram ajustadas no fecho para conservar pelo menos 4,5:1 também na superfície elevada, incluindo o wearable selecionado. Cor identifica um estado suportado pelos dados, acompanhado por palavras. Ausência de emergência não comprova saúde dos sensores. Real e Simulação são origens, com círculo/losango neutros; não são estados de saúde.

Divisórias de painéis são decorativas. A identificação de campos e o foco usam texto/bordas de alto contraste, em vez de depender de `--lg-divider`. Controlos desativados mantêm texto secundário legível, sem desvanecer todo o controlo por opacidade. Mantêm `disabled`/`aria-disabled` e a indicação visual de indisponibilidade.

O tema fica em `html[data-theme]`, com `color-scheme` correspondente. A cor do navegador, declarada em `index.html`, é preenchida pelo controlo de tema a partir do valor calculado de `--lg-canvas`, acompanhando claro/escuro sem duplicar cores em JavaScript.

## Tipografia e ativos

- Interface: **Plus Jakarta Sans**, variável 200–800; usar normalmente 400, 500 e 600.
- Identificadores: **IBM Plex Mono** 400/500, apenas em DevEUI, coordenadas GPS e identificadores técnicos. Contagens, distâncias, idades, datas e contagens decrescentes usam a fonte de interface com `tabular-nums`.
- Títulos de página: 26–32px; secções: 17px; texto operacional: 13–16px; nenhum texto operacional declarado abaixo de **12px**.
- Campos e seletores do técnico: **16px** para legibilidade e utilização móvel.
- `lg-number` identifica leitura numérica de interface; `lg-data` e `operator-identifier` identificam dados técnicos monoespaçados.

Ativos locais mantidos em `public/fonts/`:

| Ficheiro | Utilização |
| --- | --- |
| `PlusJakartaSans-Variable.ttf` | Interface |
| `IBMPlexMono-Regular.woff2` | Identificadores, peso 400 |
| `IBMPlexMono-Medium.woff2` | Identificadores, peso 500 |
| `Plus-Jakarta-Sans-OFL.txt`, `IBM-Plex-OFL.txt` | Licenças SIL OFL |
| `Plus-Jakarta-Sans-SOURCES.md`, `IBM-Plex-SOURCES.md` | Proveniência dos ativos |

Inter e IBM Plex Sans, bem como a licença exclusiva de Inter, foram removidos. IBM Plex Mono continua abrangido pela licença IBM Plex conservada. Não há fontes servidas por CDN. O logótipo existente mantém-se.

## Espaçamento, forma e layout

Painéis independentes usam raio de **8px**; campos e botões, **6px**. Separação habitual entre painéis: **16–20px**. Padding habitual: 20–24px, reduzido para 16–20px no móvel. Estados de hover mudam a superfície ou borda, sem deslocar cartões. Não introduzir sombras decorativas, gradientes ou acentos cromáticos sem significado.

A Visão Geral conserva os quatro KPIs e a grelha desktop `minmax(0, 1.65fr) minmax(300px, 1fr)`: mapa/atividade na primeira linha, inspeção/estado dos wearables na segunda. As listas laterais têm scroll interno. No empilhamento, a ordem é mapa → inspeção → estado dos wearables → atividade. A inspeção apresenta contacto, GPS, técnico/local, DevEUI copiável e origem, sem duplicar timestamps ou inventar precisão.

Os restantes painéis conservam a hierarquia aprovada:

| Área | Organização e regras preservadas |
| --- | --- |
| Incidentes | Filtros separados; prioridade, tempo, técnico/local e próxima ação antes dos detalhes. Ordenação, RESET_NORMAL e confirmações mantidos. |
| Dispositivos / MQTT | Grelha alinhada ao topo; expandir identidade TTN nunca estica os vizinhos. Criação/eliminação e atalhos de rejeição mantidos. |
| Monitorização | Identidade/seletor, contacto, GPS e eventos separados. Sem acrescentar HDOP ou sinais vitais ao protocolo. |
| Trabalhos | Operação e atribuições pendentes separadas do catálogo administrativo. |
| Técnicos | Erros junto dos campos, foco no primeiro erro e loading por ação. Eliminação irreversível com confirmação. |
| Histórico | Datas, limites e paginação; linhas discretas e neutras para ocorrências encerradas. |
| Drone | Telemetria/GPS, planeamento e execução/testes separados. Restrições de ensaio visíveis antes do mapa. Rascunhos e confirmações mantidos. |
| Simulador | Controlos globais no topo; estado/comunicação, GPS e eventos agrupados por wearable. |
| Técnico | Dados e localização ao iniciar; resumo/tempo restante, sensores, mapa, gestão e emergências separados na tarefa ativa. |

## Dropdown e calendário

O componente de dropdown é `CustomSelect.jsx` (o SelectField do sistema). `WorkSelect`/`TaskSelect` são adaptações deste componente, não selects nativos. `DatePickerField.jsx` é o único campo de calendário. Não reintroduzir `<select>`, `<input type="date">` ou `datetime-local` nativos.

Os dois componentes aceitam `value`/`defaultValue`, `onChange`, `name`, `id`, `label`, `required`, `disabled`, `form` e atributos ARIA. Os callbacks mantêm `event.target.value`/`name`; os valores de dropdown são strings. O proxy de texto conserva `FormData`, validação, `form.reset()` e o encaminhamento de foco de `form.elements.namedItem(...)` para o controlo visível.

- **CustomSelect:** trigger com semântica de combobox, listbox com opção selecionada neutra e visto. Setas, Home/End e pesquisa por letras percorrem opções válidas; Enter/Space confirmam; Tab confirma e avança; Escape cancela; clique fora fecha. Itens desativados não são selecionáveis.
- **DatePickerField:** apresentação `dd/mm/aaaa`, valor `YYYY-MM-DD`; calendário `pt-PT` de segunda a domingo, navegação mensal, dia atual/selecionado, Hoje e Limpar. Respeita `min`/`max`. Setas movem por dias/semanas, Home/End pela semana e PageUp/PageDown pelo mês (Shift: ano). Com `type="datetime-local"`, conserva `YYYY-MM-DDTHH:mm`, hora local e confirmação, sem conversão para UTC.
- **Popover:** abre para cima se necessário, limita largura/altura à janela e permite scroll interno. Reposiciona com scroll/resize e fica dentro do diálogo que contém o campo, usando a camada superior quando suportada. Escape fecha o campo e devolve foco sem fechar também o diálogo exterior.
- **Rótulos:** usar `label`, `htmlFor`/`id` ou nome acessível explícito; ligar ajuda/erros por `aria-describedby`.

## Mapas

OpenStreetMap conserva a cartografia original, sem filtros invertidos. `--lg-map-*`, definidos apenas em `design-v2.css`, fornecem superfícies, rótulos e símbolos com contraste sobre a cartografia clara nos dois temas. Os caminhos SVG Leaflet usam `var(--lg-map-…)`, acompanhando os tokens sem cores duplicadas nos componentes.

Sem fix válido, a Visão Geral mantém o mapa e enquadra Portugal Continental pelos bounds `[[36.95, -9.55], [42.15, -6.15]]`. O primeiro ponto válido aproxima; vários pontos são enquadrados; uma seleção deliberada foca o wearable. Heartbeats com posição inalterada preservam a navegação manual. Ver Portugal e Recentrar mantêm as funções existentes.

O mapa do técnico conserva geolocalização, introdução de coordenadas, toque/clique e confirmação do ponto. O marcador de trabalho e a partida do drone são neutros; os candidatos pendentes usam aviso. Zoom dispõe de alvos de 44px nos percursos móveis. Popups, tooltips e atribuição cartográfica usam fonte de interface e tokens próprios do mapa.

## Foco, movimento e sincronização offline

Foco visível com contorno de 2px e contraste alto. Há acesso Saltar para o conteúdo no operador e no técnico. Os diálogos nativos mantêm foco contido e Escape, com bloqueio enquanto uma ação protegida está em execução; confirmações destrutivas começam na opção de cancelar/conservar. Erros de validação continuam junto ao campo e o primeiro erro recebe foco.

A confirmação offline é um grupo no fluxo da página, não um modal. Mantém o nome explícito da ação, consulta da central, nova tentativa, reaplicação e verificação do identificador antes do descarte. Cancelar/Escape devolve foco ao botão que abriu a confirmação; o descarte confirmado foca o conteúdo persistente. O destaque vermelho fica no botão final destrutivo.

`prefers-reduced-motion` desativa a rotação do indicador de login, movimentos animados da câmara e transições Leaflet. Não existem `transition: all` ou loops decorativos. Toque deve ter alvo de pelo menos 44px; o layout deve conter nomes/identificadores longos sem scroll horizontal da página. Tabelas extensas podem conservar scroll interno acessível.

## Verificação do sistema

`designSystem.test.js` impede regressões de contraste dos tokens nos dois temas e nas superfícies normais/elevadas, referências a variáveis v1, cores fora da paleta, controlos nativos, tamanhos inferiores a 12px e ativos de fontes obsoletos. Os testes funcionais existentes mantêm os contratos operacionais. A auditoria usa as Web Interface Guidelines incluídas no projeto.

O grupo confirmou a verificação visual da interface nos estados e tamanhos de ecrã utilizados nos ensaios do protótipo, incluindo os comportamentos de foco, disposição e overflow nesses percursos. Esta validação funcional complementa os testes automatizados, sem extrapolar para todos os dispositivos ou estados possíveis. [Validações concluídas](docs/validation.md#validações-funcionais-e-físicas-concluídas).
