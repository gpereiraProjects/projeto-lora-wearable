---
name: LoRa Guardian — Telemetria de Engenharia
description: Direção neutra v2 refinada; Login, shell, Visão Geral e Fases 2–3 do operador; dezembro de 2026.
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

Âmbito aprovado: tokens v2, Login, shell do operador e Visão Geral (Fase 1); Incidentes, Dispositivos com diagnósticos/Log MQTT e Monitorização (Fase 2); Trabalhos, Técnicos e Histórico (Fase 3). Drone, Simulador e Área do Técnico usam agora os mesmos painéis e controlos v2 (Fase 4), preservando os seus comportamentos. Os tokens e regras CSS legados permanecem disponíveis até à limpeza da Fase 5. A prancha histórica em `docs/design-proposal.html` documenta a proposta inicial; o presente ficheiro e o código da aplicação definem o refinamento atual.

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

### Dropdowns e calendários partilhados

`CustomSelect.jsx` e `DatePickerField.jsx` substituem os controlos nativos em toda a aplicação, incluindo os consumidores de `WorkSelect` na Área do Técnico. A mudança restringe-se aos campos; não migra o restante conteúdo das páginas ainda legadas. Não acrescentam dependências: usam React, React DOM e os ícones Lucide já instalados.

Os dois campos usam exclusivamente tokens `--lg-*`: Plus Jakarta Sans com números tabulares, painel neutro no campo, superfície elevada no popover, divisória subtil, raio de 6px no controlo e 8px no menu. O foco tem contorno de alto contraste. Não usam o azul de seleção nem o calendário do sistema operativo.

- **CustomSelect:** aceita `value`/`defaultValue`, `onChange`, `name`, `id`, `label`, `required`, `disabled`, `form` e atributos ARIA. As opções podem continuar a ser declaradas como filhos `<option>`; são convertidas em itens de listbox, sem gerar um select nativo. ArrowUp/ArrowDown, Home/End e pesquisa por letras percorrem opções válidas; Enter/Space confirmam, Tab confirma e avança, Escape cancela. Clique fora fecha. Itens desativados não são selecionáveis. O selecionado usa fundo neutro e um visto, sem sublinhado.
- **DatePickerField:** apresenta `dd/mm/aaaa`, conservando `YYYY-MM-DD` no estado, callbacks e formulário. Calendário mensal em `pt-PT`, de segunda a domingo, com navegação entre meses, dia atual, dia escolhido, Hoje e Limpar. Respeita `min` e `max`, inclusive nos limites. ArrowLeft/Right e ArrowUp/Down avançam dias/semanas; Home/End navegam na semana e PageUp/PageDown no mês (com Shift, no ano). Escape fecha e devolve foco ao campo. Com `type="datetime-local"`, usa `YYYY-MM-DDTHH:mm`, mostra hora local e inclui um campo de hora e confirmação; não converte para UTC.
- **Formulários e foco:** preservam valores de `name`, `FormData`, campos obrigatórios, estado controlado ou não controlado, `form.reset()` e callbacks com `event.target.value`/`name`. Um proxy de texto invisível mantém a validação HTML; não é `readonly` nem `type="hidden"`. Focar esse campo através de `form.elements.namedItem(...)` encaminha o foco para o controlo visível. Os erros de domínio existentes continuam a ser geridos pelos formulários.
- **Popover:** largura e altura limitadas à janela, abertura para cima quando necessário, scroll interno e reposicionamento ao deslocar/redimensionar. É colocado no diálogo que contém o campo, quando existe, e usa a camada superior do navegador quando disponível, evitando ficar cortado pelos painéis ou atrás de um diálogo modal.

Preferir `label="Desde"`/`label="Origem"`, ou um `<label htmlFor>` ligado ao `id`. Preservar `aria-describedby` para ajuda/erro. Os valores dos dropdowns são strings, tal como num select HTML; converter para número no callback quando o estado o exige. Na Fase 4 e em novas funcionalidades, reutilizar estes componentes em vez de reintroduzir selects ou calendários nativos. A utilização atual de datas está em `RecordWindowControls`; não existem campos datetime-local em produção nesta fase.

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

A Fase 2 identifica estas três páginas com `operator-phase2-page` e ativa a base partilhada `operator-data-page`. Os componentes partilhados herdam os tokens v2 através de aliases locais, sem redefinir a paleta global nem os estilos das páginas ainda não migradas. Os diálogos de dispositivos herdam o mesmo âmbito, incluindo quando estão na camada superior do navegador.

- **Base:** Plus Jakarta Sans com números tabulares, painéis de 8px, controlos de 6px, separação habitual de 20px e padding de 24px (16–20px no móvel). Mono apenas em DevEUI, GPS e identificadores técnicos de dispositivo/evento; datas, contadores, FPort e durações ficam na fonte principal.
- **Incidentes:** filtros num painel próprio; cartões neutros separados por 16px, com prioridade, tempo decorrido, técnico/local e ação seguinte antes dos detalhes expansíveis. Emergências ativas usam vermelho; atrasos, falhas de comandos e validação usam aviso âmbar. Confirmação, estados e regras de envio de RESET_NORMAL mantêm-se.
- **Dispositivos:** grelha com `align-items: start`; cada cartão empilha o conteúdo no topo com gap fixo. Abrir a identidade TTN não altera a altura dos cartões vizinhos. Criação, configuração e eliminação usam as mesmas superfícies; vermelho apenas nas ações destrutivas. A validação de DevEUI e os avisos de associações permanecem.
- **Diagnósticos e Log MQTT:** origem neutra, subscrição/aceitação confirmada em verde e rejeição/falha em âmbar. Contadores tabulares, identificadores mono, filtros e tabela com scroll próprio e cabeçalho visível. Todos os atalhos para corrigir/registar identidades continuam disponíveis.
- **Monitorização:** seletor num painel próprio, contacto e GPS em dois painéis e eventos filtrados/limitados num painel separado. Sem HDOP, gráfico de BPM ou valores de sinais vitais nesta vista; o Histórico mantém os seus detalhes anteriores. Coordenadas e idade do fix só aparecem quando disponíveis e válidas; a idade inclui o tempo desde a receção.

No móvel, os painéis de contacto/GPS empilham. Formulários, filtros e ações dos diálogos adaptam-se à largura disponível; a tabela MQTT conserva scroll horizontal e foco visível.

### Fase 3 — Trabalhos, Técnicos e Histórico

Estas páginas ativam a mesma base `operator-data-page`, com o âmbito adicional `operator-phase3-page`. A tipografia, os números tabulares, as superfícies e os raios são os aprovados nas fases anteriores. Os tokens legados continuam disponíveis para as páginas não migradas.

- **Trabalhos:** duas áreas claramente identificadas: acompanhamento operacional (atribuições a confirmar e trabalhos em curso) e configuração (catálogo de tipos de trabalho). No desktop, a configuração ocupa uma coluna independente; abaixo de 1200px, surge depois do acompanhamento. Os painéis têm gap de 20px e os cartões empilham no topo. Âmbar apenas para atrasos ou associações pendentes; uma atribuição confirmada pode usar verde. O mapa de confirmação usa um ponto neutro para o trabalho e âmbar para os candidatos pendentes, sem alterar os mapas da Área do Técnico.
- **Técnicos:** lista com identidade e ação por linha; criação e confirmação de eliminação usam os diálogos v2. Erros por campo, foco no primeiro erro, bloqueios e loading por ação mantêm-se. A ação na lista é neutra; só o botão final «Apagar permanentemente» recebe vermelho. O aviso irreversível completo e a indicação de trabalhos/incidentes associados permanecem visíveis.
- **Histórico:** filtros de datas e tamanho de página num painel próprio; ocorrências, incidentes encerrados e trabalhos terminados em painéis separados. Dentro das listas, divisórias subtis substituem caixas pesadas por registo. O texto e os estados arquivados são neutros; origem Real/Simulação usa apenas rótulo e símbolo discretos. Uma emergência ativa no aviso global continua prioritária, mas não empresta vermelho aos registos concluídos.
- **Paginação do Histórico:** navegação independente para cada uma das três listas, com contagem de página, Anterior e Seguinte. Alterar datas, limite ou origem repõe a primeira página. A janela temporal é aplicada antes da paginação e uma página fora dos limites é ajustada ao total disponível. A Monitorização mantém os seus controlos e limite anteriores.

DevEUI, coordenadas e identificadores técnicos usam mono; nomes, emails, datas, distâncias, contagens e durações usam a fonte de interface. Os percursos de confirmação, criação e eliminação continuam a usar os mesmos endpoints e validações.

### Fase 4 - Drone, Simulador e Área do Técnico

Drone e Simulador ativam `operator-data-page operator-phase4-page`. A Área do Técnico usa `technician-v2-shell`, com aliases locais para os tokens v2. Nenhum token legado é removido ou redefinido globalmente; a limpeza fica para a Fase 5. Não são acrescentadas dependências.

- **Drone:** telemetria/GPS do SITL, planeamento de missão e execução/testes são painéis independentes com gap de 20px. O GPS real do ESP32 mantém um painel próprio e origem Real. As restrições de ensaio são visíveis antes do mapa e dos campos de destino. Rascunhos, limites de distância/altitude, expiração, aprovação e confirmação separada da execução mantêm-se. Estados arquivados e fases de progresso usam superfícies neutras; falhas/restrições usam aviso. O controlo de regresso fica no fluxo do painel, com texto e borda de alto contraste nos dois temas, preservando a confirmação antes do pedido.
- **Mapas:** OpenStreetMap conserva a cartografia original, sem filtros invertidos. Os controlos cartográficos conservam contraste sobre o mapa; o ponto de partida usa contorno escuro em vez de azul. Os mapas do técnico usam o marcador neutro já existente na variante `engineering`, mantendo a escolha por toque/clique, geolocalização, coordenadas manuais, enquadramento e confirmação do ponto.
- **Simulador:** painel superior para o ensaio atual, pesquisa e conclusão com descarga do relatório. Cada wearable tem um painel expansível, alinhado ao topo, com grupos Estado e comunicação, Localização e GPS e Disparo de eventos. Todos os sensores, valores, eventos, feedback e bloqueios anteriores permanecem disponíveis. Simulação usa o mesmo rótulo/símbolo neutro das restantes páginas; não é um estado de erro.
- **Técnico:** início separado em dados do trabalho e localização; tarefa ativa separada em resumo/tempo restante, verificação do wearable, localização, gestão e emergências. Painéis de 8px, controlos de 6px, tipografia de interface com números tabulares, mono apenas para coordenadas/identificadores e contraste claro/escuro. Campos de 16px, botões com pelo menos 44px e etiquetas de checkbox com área de toque de pelo menos 44px. Grelhas passam a uma coluna no móvel; cabeçalho, ações e textos longos quebram dentro da largura disponível.
- **Sincronização offline:** painel de aviso independente com nome explícito da ação em fila, hora de gravação e bloqueios preservados. Verificar a central, tentar sincronizar e reaplicar continuam disponíveis quando as regras existentes o permitem. Descartar exige a mesma confirmação com o nome da ação, opção de conservar, Escape e foco inicial na opção de conservar. Apenas o botão final Confirmar descarte recebe destaque destrutivo vermelho.
- **Seletores/datas:** manter `WorkSelect`/`TaskSelect` sobre `CustomSelect`, incluindo nomes de campos, `FormData`, callbacks e foco de validação. Estas áreas não têm datas editáveis; os timestamps existentes continuam a ser leituras, sem introduzir calendários desnecessários. Qualquer futuro campo de data usa `DatePickerField`.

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
