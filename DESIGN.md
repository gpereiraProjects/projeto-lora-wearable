---
name: LoRa Guardian — Telemetria de Engenharia
description: Direção neutra v2 refinada; Login, shell, Visão Geral e Fase 2 operacional; dezembro de 2026.
colors:
  light-canvas: "#F4F3EF"
  light-panel: "#FFFFFF"
  light-elevated: "#EAE8E1"
  light-divider: "#D5D4CE"
  light-text: "#121212"
  light-secondary: "#52524E"
  light-action: "#121212"
  light-on-action: "#FFFFFF"
  light-emergency: "#D92D20"
  light-warning: "#B54708"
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
  dark-emergency: "#F04438"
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

# LoRa Guardian — Telemetria de Engenharia

## Overview

**Direção neutra v2, refinada após revisão visual da Fase 1.** A precisão vem da hierarquia, do alinhamento e da legibilidade dos dados. A interface passa a ter uma voz mais humana e três espaços independentes, com respiro entre superfícies.

O tema claro continua a referência principal: papel técnico quente, painéis brancos e texto de tinta. O escuro usa grafite e carvão sem subtom azul. Mantêm-se o logótipo existente e as preferências de tema guardadas. Não introduzir acentos luminosos, superfícies pastel ou sombras decorativas.

Âmbito aprovado: tokens v2, Login, shell do operador e Visão Geral (Fase 1); Incidentes, Dispositivos com diagnósticos/Log MQTT e Monitorização (Fase 2). Trabalhos, Técnicos, Histórico, Drone, Simulador e Área do Técnico conservam os seus tokens e comportamentos. A prancha histórica em `docs/design-proposal.html` documenta a proposta inicial; o presente ficheiro e o código da aplicação definem o refinamento atual.

Os dados visíveis nesta área são exclusivamente operacionais: incidente e respetivo estado, técnico, local, posição GPS, validade e idade do fix, contacto, DevEUI e origem. Não acrescentar campos que não chegam pelo protocolo, nem valores demonstrativos à aplicação.

## Colors

Os tokens aditivos `--lg-*` mantêm a paleta neutra. Os tokens legados `--bg`, `--panel`, `--soft`, `--line`, `--text`, `--sub` e `--accent` não são redefinidos pela migração.

| Papel | Claro | Escuro |
| --- | --- | --- |
| Canvas | `#F4F3EF` | `#111112` |
| Painel | `#FFFFFF` | `#18181A` |
| Superfície de apoio | `#EAE8E1` | `#222225` |
| Borda subtil | `#D5D4CE` | `#2E2E32` |
| Texto primário | `#121212` | `#F2F2F0` |
| Texto secundário | `#52524E` | `#B0B0AA` |
| Primário / texto | `#121212` / `#FFFFFF` | `#F2F2F0` / `#111112` |

No escuro, a estrutura do shell pode usar `#4A4A50`; foco e texto mantêm o contraste claro. A separação dos painéis usa bordas subtis, com uma diferença de superfície visível relativamente ao canvas.

| Semântica | Claro | Escuro | Aplicação |
| --- | --- | --- | --- |
| Emergência ativa / destruição | `#D92D20` | `#F04438` | Estado efetivamente ativo ou ação destrutiva |
| Aviso, atraso, ausência de contacto | `#B54708` | `#F79009` | Motivo explícito |
| Contacto confirmado | `#067647` | `#32D583` | Apenas quando suportado pelos dados |
| Real | Neutro | Neutro | Círculo e rótulo discreto |
| Simulação | Neutro | Neutro | Losango e rótulo explícito |

A origem não tem um fundo cromático nem uma moldura pesada. Na atividade recente, o texto e o pequeno símbolo são suficientes. A cor não substitui palavras ou formas. Zero emergências é neutro; a ausência de incidente não prova que todos os subsistemas estejam operacionais.

Texto pequeno vermelho usa o painel, garantindo contraste. Não o colocar sobre o canvas quente do tema claro nem sobre a superfície elevada no escuro. A cartografia OpenStreetMap conserva a sua apresentação própria, sem inversão de cores.

## Typography

**Interface: Plus Jakarta Sans**, alojada localmente em `public/fonts/PlusJakartaSans-Variable.ttf`, com licença SIL OFL e pesos variáveis 200–800; utilizar normalmente 400, 500 e 600. Fallback: Arial e sans-serif. Não há dependência de um serviço externo de fontes em produção.

**Monoespaçada: IBM Plex Mono**, também local, reservada estritamente ao DevEUI e às coordenadas GPS. Não usar em contadores, datas, horas, idades ou durações.

| Informação | Família | Regra numérica |
| --- | --- | --- |
| Títulos, navegação e texto | Plus Jakarta Sans | Natural |
| KPI e contagens de navegação | Plus Jakarta Sans | `font-variant-numeric: tabular-nums` |
| Datas, horas e durações | Plus Jakarta Sans | `tabular-nums`, sem zero cortado |
| DevEUI e coordenadas GPS | IBM Plex Mono | `tabular-nums lining-nums` |

Títulos de página: 26–32px; secções: 17px; texto operacional: 13–14px; contexto e rótulos: pelo menos 12px. As hierarquias dependem de tamanho, peso e espaço, sem converter todos os rótulos em caixa alta.

Os utilitários têm responsabilidades distintas: `lg-number` usa a fonte principal com números tabulares; `lg-data` usa mono apenas nos dois identificadores técnicos referidos. As fontes de interface anteriores podem permanecer como ativos legados, mas não são usadas pelos tokens v2.

## Layout

### Três espaços independentes

Separar blocos por 16–20px, usando canvas e superfícies de painel distintas. Não ligar os painéis por uma grelha contínua de 1px. Padding habitual de 20–24px; no móvel, 16–20px.

1. **Resumo operacional:** cabeçalho com os filtros Real / Simulação / Ambos e, quando existir, o botão compacto Descarregar último relatório Excel. Não criar uma faixa adicional só para o relatório. As quatro métricas são quatro cartões separados com espaço interior.
2. **Mapa e inspeção:** o mapa ocupa um painel próprio dominante à esquerda. A inspeção é outro painel abaixo, com separação de 20px e grupos de informação livres de linhas internas de tabela.
3. **Atividade recente:** painel independente à direita, alinhado à altura do painel de mapa. O título permanece visível e o corpo tem scroll interno, incluindo a lista de estados dos wearables.

No desktop, a grelha usa uma coluna de mapa mais larga e uma coluna lateral de pelo menos 280px. A contenção de tamanho da coluna lateral impede que a lista aumente a altura da linha do mapa. Abaixo de 1100px, os painéis empilham e a atividade conserva altura limitada com scroll próprio. As métricas passam a duas colunas nos ecrãs menores.

O shell mantém navegação de 218px no desktop, logótipo existente, controlo de tema, filtros e acesso às restantes secções. As mensagens de emergência continuam prioritárias e não desaparecem por causa de um filtro de origem.

### Login

Manter o split-screen assimétrico e o logótipo. A nova fonte aplica-se também ao formulário e ao bloco editorial. Controlos usam raio de 6px, com autenticação, ajuda, erros por campo e visibilidade da palavra-passe preservados.

## Elevation & Depth

Profundidade por contraste entre canvas e painel, não por sombras ou efeitos de brilho. Bordas de 1px são discretas e limitam cada bloco; não desenham uma folha de cálculo dentro da inspeção.

Hover altera a borda ou a superfície neutra sem mover, ampliar ou levantar cartões. Evitar fundos cromáticos extensos. Os controlos cartográficos podem manter o branco e o texto escuro nos dois temas para permanecerem legíveis sobre o OpenStreetMap.

## Shapes

Painéis: raio de **8px**. Botões, campos e controlos: raio de **6px**. As formas círculo/losango dos marcadores e da origem mantêm a função semântica.

Ícones pequenos, consistentes e acompanhados por rótulos quando necessário. Controlos interativos têm área de toque de pelo menos 44px. O DevEUI oferece um botão de cópia com confirmação acessível e texto selecionável caso a área de transferência não esteja disponível.

## Components

### Resumo e relatório

Cartões KPI com label clara, valor de 30px na fonte principal e números tabulares. O valor pode receber cor de estado; o cartão mantém fundo neutro. Os cliques continuam a abrir as secções correspondentes.

O relatório usa a ação existente de descarga, com estado ocupado e feedback preservados. Só aparece quando existe um relatório, junto aos filtros, sem criar um painel vazio.

### Inspeção do wearable

Mostrar apenas estes grupos:

- **Contacto:** estado, último contacto e há quanto tempo; um único timestamp.
- **GPS:** coordenadas, validade e idade do fix quando disponíveis. Sem fix válido, mostrar o estado sem inventar coordenadas ou idade.
- **Técnico / local:** uma linha contextual limpa no cabeçalho.
- **DevEUI:** identificador monoespaçado, selecionável e copiável.
- **Origem:** Real ou Simulação, com símbolo neutro.

Não repetir a data em grupos separados de mensagem, heartbeat e contacto. A idade do fix continua a somar a idade comunicada ao tempo decorrido desde a receção. A inspeção não transforma uma leitura antiga em localização atual.

### Mapa sempre visível

O OpenStreetMap é montado mesmo sem dispositivos, sem fix válido e enquanto se aguardam os primeiros dados da central. Nunca o substituir por um painel vazio ou uma mensagem que tape a cartografia.

Sem posições válidas, usar os bounds de Portugal Continental `[[36.95, -9.55], [42.15, -6.15]]`. Mostrar apenas um indicador num canto: “Sem fix GPS válido — vista Portugal Continental”, sem cobrir a atribuição cartográfica.

Com a primeira posição válida, aproximar a zoom 15. Com vários pontos, enquadrar o conjunto com limite máximo de zoom 16. Uma seleção explícita de wearable válido aproxima a sua posição, incluindo nova seleção do mesmo wearable. Movimento suave respeita a preferência de movimento reduzido.

Heartbeats com as mesmas coordenadas não desfazem a navegação manual. Novas coordenadas ou uma seleção explícita podem alterar o enquadramento. Se desaparecerem todas as posições válidas, voltar à vista de Portugal Continental.

**Ver Portugal** repõe o enquadramento continental. **Recentrar** enquadra as posições disponíveis no filtro atual; fica desativado se não existir nenhuma. Os filtros de origem, seleção e detalhes continuam independentes das regras de geração e resolução de incidentes.

### Atividade recente

Etiquetas de origem leves, sem moldura em torno de Real. Separadores de lista discretos, texto legível e datas na fonte principal. A lista tem altura limitada, scroll interno discreto e uma região focável pelo teclado. O detalhe de eventos mantém o acesso à monitorização.

### Fase 2 — Incidentes, Dispositivos/TTN e Monitorização

O âmbito `operator-phase2-page` aplica a linguagem aprovada apenas nestas três páginas. Os componentes partilhados herdam os tokens v2 através de aliases locais, sem redefinir a paleta global nem os estilos das páginas ainda não migradas. Os diálogos de dispositivos herdam o mesmo âmbito, incluindo quando estão na camada superior do navegador.

- **Base:** Plus Jakarta Sans com números tabulares, painéis de 8px, controlos de 6px, separação habitual de 20px e padding de 24px (16–20px no móvel). Mono apenas em DevEUI, GPS e identificadores técnicos de dispositivo/evento; datas, contadores, FPort e durações ficam na fonte principal.
- **Incidentes:** filtros num painel próprio; cartões neutros separados por 16px, com prioridade, tempo decorrido, técnico/local e ação seguinte antes dos detalhes expansíveis. Emergências ativas usam vermelho; atrasos, falhas de comandos e validação usam aviso âmbar. Confirmação, estados e regras de envio de RESET_NORMAL mantêm-se.
- **Dispositivos:** grelha com `align-items: start`; cada cartão empilha o conteúdo no topo com gap fixo. Abrir a identidade TTN não altera a altura dos cartões vizinhos. Criação, configuração e eliminação usam as mesmas superfícies; vermelho apenas nas ações destrutivas. A validação de DevEUI e os avisos de associações permanecem.
- **Diagnósticos e Log MQTT:** origem neutra, subscrição/aceitação confirmada em verde e rejeição/falha em âmbar. Contadores tabulares, identificadores mono, filtros e tabela com scroll próprio e cabeçalho visível. Todos os atalhos para corrigir/registar identidades continuam disponíveis.
- **Monitorização:** seletor num painel próprio, contacto e GPS em dois painéis e eventos filtrados/limitados num painel separado. Sem HDOP, gráfico de BPM ou valores de sinais vitais nesta vista; o Histórico mantém os seus detalhes anteriores. Coordenadas e idade do fix só aparecem quando disponíveis e válidas; a idade inclui o tempo desde a receção.

No móvel, os painéis de contacto/GPS empilham. Formulários, filtros e ações dos diálogos adaptam-se à largura disponível; a tabela MQTT conserva scroll horizontal e foco visível.

## Do's and Don'ts

### Do

- Preservar a paleta neutra nos dois temas.
- Separar os espaços com 16–20px, painéis de 8px e controlos de 6px.
- Usar números tabulares na fonte principal em contadores e timestamps.
- Reservar mono a DevEUI e coordenadas.
- Mostrar o mapa mesmo sem dados e preservar a navegação manual em atualizações idênticas.
- Apresentar apenas campos efetivamente recebidos, distinguindo ausência de contacto e ausência de fix.
- Manter as regras operacionais, filtros, autenticação e estilos legados das secções fora do âmbito.

### Don't

- Reintroduzir acentos azulados, etiquetas pastel ou sombras decorativas.
- Voltar a unir toda a página por divisórias de 1px sem espaço entre painéis.
- Repetir timestamps na inspeção ou inventar precisão e telemetria não transmitidas.
- Usar uma fonte de terminal para números comuns da interface.
- Recentrar automaticamente o mapa em cada heartbeat com coordenadas inalteradas.
- Fazer a altura da atividade aumentar indefinidamente a página.
