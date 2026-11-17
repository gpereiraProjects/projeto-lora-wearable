# Execução de missões no ArduCopter SITL Windows

O operador prepara e aprova uma missão ligada a um alerta. Depois confirma separadamente que quer executar o voo.
O controlador seleciona GUIDED, arma o SITL, descola à altitude aprovada, envia um destino GPS, confirma chegada, pede RTL e confirma aterragem e desarmamento.
Não é feito upload de uma missão AUTO: este primeiro executor usa comandos GUIDED e um destino global de posição.

## Ativar

O teste exige a instância ArduCopter instalada pelo Mission Planner, com o modelo interno `+` e as portas TCP locais 5760 e 5762.
O processo e os dois listeners devem ter o mesmo PID. O peer TCP de controlo também é verificado pelo Windows.
O endpoint de telemetria deve ser exatamente `tcp://127.0.0.1:5760`; espelhos UDP não permitem executar.
São recusados processos com opções `--serial`, `--uart` ou `--sim-address`.

Reiniciar o SITL, apenas se estiver desarmado, usando o script atualizado:

```powershell
& .\scripts\start-sitl.ps1
$env:DRONE_ENABLED = 'true'
$env:DRONE_ENDPOINT = 'tcp://127.0.0.1:5760'
$env:DRONE_EXECUTION_ENABLED = 'true'
npm run start:demo
```

Se já existir um simulador na porta 5760, terminar a instância anterior só depois de confirmar que está desarmada.
O script configura o failsafe antes do arranque: `MAV_GCS_SYSID=254`, `FS_GCS_ENABLE=1`, `FS_GCS_TIMEOUT=5`, `SIM_SPEEDUP=1`.
O controlador lê e verifica estes parâmetros por MAVLink; não altera parâmetros em execução nem desativa verificações de armamento.
São mantidos os fluxos de posição e estado na porta de leitura.

## Interface experimental e API

Os passos abaixo descrevem a interface anterior de drone, que permanece no código mas não está montada na vista atual do operador. Para ensaios sem essa interface, usar as [rotas de despacho](drone-dispatch.md) e as rotas de execução indicadas abaixo, com sessão de operador.

1. Criar ou abrir um alerta com GPS recente, avaliar as condições e preparar um rascunho.
2. Rever e aprovar a missão simulada.
3. Na secção **Execução no simulador**, marcar a confirmação de armamento e descolagem e escolher **Executar no simulador**.
4. Acompanhar as fases no alerta ou na página Drone.
5. Para interromper a ida, marcar a confirmação de regresso e escolher **Regressar no simulador**.

O cenário de técnico a 100 m continua disponível; a meteorologia favorável é fictícia e está identificada.
A aprovação não inicia voo. Há apenas uma execução ativa de cada vez. Uma aprovação consumida não pode ser executada novamente, mesmo após falha.
Antes de executar, o backend volta a verificar a decisão do alerta, meteorologia, GPS, bateria, distância, validade e estado no solo.

## Falhas

- ARM e TAKEOFF são transmitidos uma única vez, sem tentativas automáticas. COMMAND_ACK é correlacionado com comando e IDs de destino.
- Comando recusado, ACK ausente ou timeout de fase interrompe a sequência. Se a telemetria confirmar drone armado e houver ligação, é pedido RTL uma única vez.
- Perda da telemetria ou do canal de comandos termina o controlador, sem reconexão ou retoma automáticas; o heartbeat GCS cessa e o failsafe do SITL assume a recuperação.
- Alteração externa do modo de voo entrega o controlo ao operador; o executor não força outro modo.
- Bateria abaixo de 20% durante a ida pede regresso antecipado.
- O regresso só fica concluído depois de confirmar proximidade ao ponto inicial, altitude baixa e desarmamento. Não é enviado force-disarm.
- Ao terminar o backend, o canal fecha. Em voo, o failsafe do simulador deve executar RTL/Land após perder o heartbeat.

O controlador não substitui uma estação de controlo: manter o Mission Planner disponível para verificar falhas ou assumir controlo.
Estado e histórico de execução são temporários em memória. Reiniciar o backend não retoma missões nem restaura aprovações consumidas.
Não ligar aeronaves reais, RoboMaster TT ou routers de telemetria a estas portas.

## API (operador)

- `GET /api/drone/execution`: disponibilidade, fase, missão, eventos e erro.
- `POST /api/drone/missions/:id/execute`: `{"confirmation":"EXECUTAR SIMULADOR <id>"}`.
- `POST /api/drone/missions/:id/return`: `{"confirmation":"REGRESSAR SIMULADOR <id>"}`.

A execução está desativada por omissão (501), exige `DRONE_EXECUTION_ENABLED=true` e backend em memória.

Fontes: [ArduPilot Guided](https://ardupilot.org/dev/docs/copter-commands-in-guided-mode.html),
[failsafe GCS](https://ardupilot.org/copter/docs/gcs-failsafe.html),
[protocolo de comandos MAVLink](https://mavlink.io/en/services/command.html).
