# Primeiro ensaio real do Tello: comunicação e vídeo, no solo

Para o backend e o dashboard atuais, seguir o [runbook do drone](../../RUNBOOK-DRONE.md) ou o [ensaio de bancada com duas interfaces](drone-bench-phase1.md).
Não executar o CLI abaixo em simultâneo com o gateway integrado: ambos ocupam
UDP 8890 e enviam comandos SDK.

Este diagnóstico prepara a ligação ao Tello real, separada do adaptador MAVLink/ArduCopter existente. Não implementa navegação por GPS nem desvio de obstáculos. O drone fica pousado durante o ensaio.

O SDK Tello usa comandos UDP na porta 8889, estado na porta 8890 e vídeo na porta 11111. O script só permite enviar `command`, `battery?`, `streamon` e `streamoff`. Não contém comandos de armamento, descolagem, aterragem, emergência, rotação ou deslocação. `--video` ativa o vídeo durante o ensaio e tenta desligá-lo no final; fechar previamente outras aplicações que estejam a usar as portas de estado/vídeo.

## Rede

Antes do ensaio, confirmar o nome exato da rede criada pelo drone e o modo de funcionamento suportado pelo modelo/firmware. Em ligação direta, o endereço SDK habitual do Tello é `192.168.10.1`. O IP de origem tem de pertencer à interface do PC nessa rede, não ao hotspot do ESP32.

Na última configuração registada, o ESP32 enviava GPS para a central pelo hotspot Xiaomi 13T. Se o PC utilizar a mesma interface Wi-Fi para o Tello, a mudança de rede pode interromper a receção GPS por HTTPS. [Configuração do RoboMaster TT](esp32-tt-https.md#última-configuração-registada)

O backend atual suporta a topologia direta de duas interfaces descrita no runbook e o modo router com ponte autenticada do ESP32. Este CLI é apenas o diagnóstico no solo; não reconfigura a rede nem guarda palavras-passe. A compatibilidade e conectividade da topologia utilizada foram validadas pelo grupo no equipamento físico.

## Comando

Na pasta `central/backend`, depois de confirmar a interface e o IP real:

```powershell
node scripts/probe-tello.js --bind <IP-local-na-rede-do-Tello> --host 192.168.10.1 --video
```

`--bind` é obrigatório. O script recusa escutar em `0.0.0.0` e recusa um IP que não pertença ao PC. `--host` é o IP do drone, que pode ser diferente em modo estação. Sem `--video`, consulta apenas o SDK, a bateria e o estado. O ensaio normal dura oito segundos; `--duration` altera a duração em milissegundos, até 60 000.

O relatório apresenta a resposta do SDK, bateria, quantidade de pacotes de estado e de vídeo, e se o desligamento de vídeo recebeu confirmação. Os pacotes só são contados quando provêm do IP configurado para o drone. Um timeout não autoriza comandos adicionais de voo.

O CLI conta datagramas e permite validar a receção UDP. Para observar imagens descodificadas e medir o atraso, usar o vídeo do dashboard com FFmpeg. [Validação de SDK e vídeo](../../RUNBOOK-DRONE.md#42-validar-primeiro-o-sdkestado-depois-o-vídeo)

## Validação de software

```powershell
node --test src/drones/telloProbe.test.js
```

Os testes usam UDP em localhost para verificar a sequência exata de comandos permitidos, bateria/estado/vídeo, vídeo desativado por padrão e falha perante um destino sem resposta. A revisão atual do sistema Tello/RoboMaster TT foi também validada em ensaios físicos do grupo, incluindo rede, GNSS, vídeo e voo supervisionado. O CLI desta página mantém o seu âmbito de diagnóstico no solo.

Referências: [SDK 3.0 DJI](https://dl.djicdn.com/downloads/RoboMaster%20TT/Tello_SDK_3.0_User_Guide.pdf) e [exemplos oficiais Tello-Python](https://github.com/dji-sdk/Tello-Python).
