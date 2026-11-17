# Drone a partir de um alerta

O backend conserva uma avaliação experimental de apoio por drone para incidentes com GPS. A vista atual do operador está centrada no wearable e não apresenta os controlos de drone; este fluxo pode ser exercitado pela API ou pela interface anterior, se voltar a ser montada.
O destino é sempre a posição GPS registada no alerta, sem introdução manual de um destino diferente.
A localização do técnico deve ser recente (até 5 minutos). Sem posição, com posição histórica ou com incidente encerrado, a preparação fica bloqueada.

O operador pode consultar as condições nos dois locais, preparar um rascunho simulado para revisão e aprovação, ou escolher **Não enviar o drone**, com motivo.
A decisão e o resumo da avaliação ficam no incidente e no seu histórico, usando a persistência existente.
Em modo `STORAGE=memory`, estes registos desaparecem ao reiniciar o backend; em PostgreSQL são guardados com o estado existente.
As missões continuam temporárias em memória, mesmo quando a decisão do incidente foi persistida.

## Meteorologia

Fornecedor: [Open-Meteo](https://open-meteo.com/en/docs).
Partilha de coordenadas autorizada pelo utilizador em 11/11/2026 nesta conversa.
O backend envia apenas latitude e longitude arredondadas a 4 casas decimais para `api.open-meteo.com`; não envia nomes, dados de saúde ou descrição do incidente.
Cache de 5 minutos, pedidos deduplicados, timeout de 6 segundos. Não há simulação de meteorologia favorável quando o fornecedor falha.
São mostrados temperatura, vento/rajadas a 10 metros, precipitação, visibilidade, dia/noite e horas dos modelos.
Os dados são estimativas de modelos e não medições locais; pontos próximos podem partilhar a mesma célula meteorológica.

## Avaliação

Perfil **experimental SITL**, definido explicitamente em `src/droneDispatch.js`:

- Até 500 m em linha reta, com distância de ida e volta apresentada separadamente.
- Bateria recente de pelo menos 30%; não equivale a um cálculo de autonomia.
- Heartbeat e posição/GPS 3D recentes (5 segundos); preparação com drone desarmado.
- Vento até 5 m/s, rajadas até 8 m/s, sem precipitação.
- Visibilidade de pelo menos 1000 m, temperatura entre 0 e 40 °C, dia e sem código de tempo adverso.
- Meteorologia atual até 30 minutos; visibilidade horária até 90 minutos da avaliação.

Estes limites são escolhas de teste do protótipo, não especificações de um drone real ou do RoboMaster TT.
Resultado positivo significa apenas **condições compatíveis com preparação simulada**.
Viagem real permanece **não validada**: falta avaliar autonomia de ida/volta e reserva, vento à altitude de voo,
obstáculos, terreno, comunicação, espaço aéreo e autorizações.
Não é feita inferência sobre a meteorologia ao longo do percurso a partir dos dois extremos.

## API (sessão de operador obrigatória)

- `GET /api/alerts/:id/drone-assessment`: localizações, condições dos dois locais, distâncias, bloqueios, limites e decisão.
- `POST /api/alerts/:id/drone-decision`: `decision=prepare_simulation`, `reviewed=true`, `relativeAltitudeM=2..50` cria um rascunho ligado ao alerta.
- A mesma rota com `decision=do_not_send`, `reviewed=true`, `reason` de 5–500 caracteres regista a recusa e cancela a missão associada, se existir.
- `POST /api/drone/missions/:id/approve`: missões de alerta voltam a validar a decisão, GPS, bateria e meteorologia antes de aprovar.
- `POST /api/drone/missions/:id/execute` responde 501 por omissão. Com execução SITL ativada, exige confirmação de voo separada; ver `sitl-execution.md`. Preparar e aprovar continuam sem armar ou descolar.

Na interface anterior, abrir um alerta → **Avaliar envio do drone**. Essa interface permanece no código, mas não está montada na vista atual do operador; usar as rotas acima para ensaios da API.
Após alterações ao backend, reiniciar o serviço. O frontend em desenvolvimento atualiza automaticamente.
Testes: `npm test` e `npm run check` no backend; `npm test` e `npm run build` no frontend.
