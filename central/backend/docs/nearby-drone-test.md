# Testar aprovação com um técnico perto do drone

Com sessão de operador, abrir **Drone**, assinalar a confirmação do cenário fictício e escolher **Criar alerta de teste a 100 m**. O ensaio exige o modo de demonstração em memória e o adaptador SITL ligado, desarmado e com GPS válido.

O cenário cria um técnico e um dispositivo dedicados, simulados, cerca de 100 metros a norte (ou a sul perto do polo norte) do GPS atual do drone.
Não muda a posição dos técnicos existentes. O GPS desse dispositivo de teste permanece nessa localização nas leituras seguintes.
Cria um SOS com GPS e meteorologia **fictícios**, identificados no alerta. Não consulta Open-Meteo para este cenário.
Condições fictícias: dia, 20 °C, vento 1 m/s, rajadas 2 m/s, sem chuva, visibilidade 10 km.
O cenário expira após 5 minutos e deixa de ser válido após reiniciar o backend. A bateria e o GPS do drone continuam a ser validados.

Usar a API de despacho para preparar e aprovar o envio simulado. A execução SITL, quando ativada, exige confirmação própria depois da aprovação. [Rotas de despacho](drone-dispatch.md#api-sessão-de-operador-obrigatória) · [Execução SITL](sitl-execution.md)
Para criar outro cenário, assumir e encerrar primeiro o alerta de teste anterior com um resultado.

API: `POST /api/simulator/drone-nearby-alert` com `{"confirmTest":true}`, autenticado como operador.
Não existe parâmetro de cliente para substituir a meteorologia de um alerta normal.

Durante atualizações de desenvolvimento, `GUARDIAN_DEMO_RESTORE_FILE` permite repor um checkpoint JSON local do estado existente, exclusivamente com `STORAGE=memory`.
Não restaura cookies nem missões em memória. Não é uma solução de persistência: para isso usar a configuração PostgreSQL existente.
