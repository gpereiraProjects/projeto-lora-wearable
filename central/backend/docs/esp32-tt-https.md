# ESP32 RoboMaster TT — primeiro ensaio HTTPS de 11 de novembro

Este registo descreve a configuração usada em 11 de novembro. A última [configuração de rede registada](esp32-tt-rede-atual.md), de 18 de novembro, usa o hotspot Xiaomi 13T e PostgreSQL. Usar os dados dessa revisão ao retomar o ensaio.

Rede Wi-Fi: **Peres**. Dispositivo: `drone-tt-01`. Porta USB confirmada: **COM3**.

Destino do firmware:

```text
https://192.168.1.92:3443/api/ingest/drones/drone-tt-01/gps
```

A entrada HTTPS aceita apenas o POST de GPS e exige a credencial do dispositivo. A API principal continua exclusivamente em `127.0.0.1:3001`; o dashboard continua em `http://localhost:5173`. Não foi instalada nenhuma CA no Windows nem abertas portas no router. O firmware inclui a CA pública e valida o certificado do servidor. HTTP está desativado.

A palavra-passe Wi-Fi e o token estão apenas no `firmware/tt_gps/guardian_tt_config.h` privado. As chaves HTTPS estão em `central/backend/.tt-tls/`. Estes ficheiros são ignorados pelo Git. Não partilhar os ficheiros nem o binário compilado, que contém as credenciais do ESP32.

Este TT foi identificado como **ESP32-D2WD com flash de 2 MB**. Usar ESP32 core **2.0.17**, RMTT_Libs, TinyGPSPlus e as opções `FlashSize=2M,PartitionScheme=minimal`. O perfil está guardado em `firmware/tt_gps/sketch.yaml`. O perfil genérico de 4 MB provoca reinícios neste módulo.

Foi instalada uma cópia isolada do core 2.0.17 em `C:/Users/USER\Documents\Codex\tt-core-2`, preservando o core 3.3.12 do Arduino IDE. O ficheiro de configuração da ferramenta está em `C:/Users/USER\Documents\Codex\2026-11-11\referenced-chatgpt-conversation-this-is-an-3\work\arduino-tt-cli.yaml`.

## Arranque usado no ensaio de 11 de novembro

Na pasta `central/backend` do repositório, em duas janelas separadas:

```powershell
node --env-file=.env.demo --env-file=.env.drone-tt src/index.js
```

```powershell
node --env-file=.env.drone-tt scripts/tt-gps-https.js
```

O backend deste primeiro ensaio usava demonstração **em memória**. Foi guardado um checkpoint para preservar os dispositivos e incidentes num reinício. Na revisão de 18 de novembro, a central passou a usar PostgreSQL.

O TT sincroniza a hora por NTP antes de fazer HTTPS. Se não existir acesso aos servidores de hora, não desativa a validação do certificado: aguarda sincronização e mostra uma mensagem no Monitor Série.

Os certificados foram emitidos para `192.168.1.92`. Se o router alterar o IP do computador, será necessário renovar o certificado e o endereço no firmware; uma reserva DHCP no router evita essa mudança. O certificado do servidor expira em **11/11/2027**.

## Confirmar dados

Consultar `GET /api/gps-drones` com sessão de operador para verificar o módulo: pode estar online mesmo sem fix GPS. A página **Drone** da interface anterior permanece no código, mas não está montada na vista atual do operador. Uma posição só aparece após um fix válido; a altitude é GPS sobre o nível médio do mar, e não altura de voo. O TT não recebe comandos de voo nesta integração.

No Monitor Série a 115200 baud, `GPS HTTP status: 202` confirma uma nova amostra e `200` uma repetição idempotente. Fechar o Monitor Série antes de outro carregamento, pois ocupa a COM3.

## Validação física concluída — 11/11/2026

Firmware carregado no TT da COM3 com core 2.0.17 e perfil de 2 MB. A central recebeu amostras reais por HTTPS com validação da CA, respondeu 202 e publicou atualizações WebSocket. Intervalo observado: 2008 ms. Dispositivo online. Neste ensaio o GPS enviou NMEA, mas ainda estava sem fix e com 0 satélites; não foi criada uma posição fictícia.

