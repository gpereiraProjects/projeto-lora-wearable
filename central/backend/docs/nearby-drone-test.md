# Testar aprovação com um técnico perto do drone

O cenário continua disponível pela API `POST /api/simulator/drone-nearby-alert` com `{"confirmTest":true}` e sessão de operador. O antigo painel **Drone** contém o controlo visual, mas não está montado na vista atual do operador.
É necessário ter o SITL ligado, desarmado e com GPS válido. Disponível apenas na demonstração em memória com adaptador de leitura SITL.

O cenário cria um técnico e um dispositivo dedicados, simulados, cerca de 100 metros a norte (ou a sul perto do polo norte) do GPS atual do drone.
Não muda a posição dos técnicos existentes. O GPS desse dispositivo de teste permanece nessa localização nas leituras seguintes.
Cria um SOS com GPS e meteorologia **fictícios**, identificados no alerta. Não consulta Open-Meteo para este cenário.
Condições fictícias: dia, 20 °C, vento 1 m/s, rajadas 2 m/s, sem chuva, visibilidade 10 km.
O cenário expira após 5 minutos e deixa de ser válido após reiniciar o backend. A bateria e o GPS do drone continuam a ser validados.

Pela API de despacho, preparar o envio simulado, rever o rascunho e aprovar com a confirmação exigida.
Criar, preparar e aprovar não armam nem descolam. Se a execução SITL estiver ativada, existe depois uma confirmação separada para iniciar o voo; ver `sitl-execution.md`.
Para criar outro cenário, assumir e encerrar primeiro o alerta de teste anterior com um resultado.

API: `POST /api/simulator/drone-nearby-alert` com `{"confirmTest":true}`, autenticado como operador.
Não existe parâmetro de cliente para substituir a meteorologia de um alerta normal.

Durante atualizações de desenvolvimento, `GUARDIAN_DEMO_RESTORE_FILE` permite repor um checkpoint JSON local do estado existente, exclusivamente com `STORAGE=memory`.
Não restaura cookies nem missões em memória. Não é uma solução de persistência: para isso usar a configuração PostgreSQL existente.
