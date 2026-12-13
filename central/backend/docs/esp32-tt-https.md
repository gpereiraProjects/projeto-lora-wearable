# ESP32 RoboMaster TT — ligação HTTPS

## Última configuração registada

O ensaio de 18 de novembro de 2026 usou o hotspot **Xiaomi 13T** em 2,4 GHz, PostgreSQL e o dispositivo `drone-tt-01` ligado por USB na **COM3**. A central recebeu respostas HTTP 202, com o TT online e o relógio sincronizado. O GPS recebeu NMEA sem obter fix nesse ensaio.

Destino do firmware:

```text
https://<TT_HTTPS_HOST>:3443/api/ingest/drones/drone-tt-01/gps
```

A entrada aceita apenas `POST /api/ingest/drones/drone-tt-01/gps` por TLS 1.2 ou superior e usa a porta 3443 por omissão. Compara o SHA-256 do Bearer com `DRONE_TT_TOKEN_SHA256` em tempo constante e encaminha o pedido por HTTP para `http://127.0.0.1:3001` por omissão. `API_PROXY_TARGET` aceita uma origem HTTP sem caminho, credenciais, query ou fragmento. Se estiver ausente, o proxy usa `HOST` e `PORT`, convertendo um endereço de escuta wildcard em loopback. O navegador acede ao dashboard pela porta 5173.

O firmware valida o certificado do proxy com a CA configurada. Em caso de mudança de rede, rever o SSID, o destino no firmware, `TT_HTTPS_HOST` e o SAN do certificado para o novo endereço.

A palavra-passe Wi-Fi e o token estão apenas no `firmware/tt_gps/guardian_tt_config.h` privado. As chaves HTTPS estão em `central/backend/.tt-tls/`. Estes ficheiros são ignorados pelo Git. Não partilhar os ficheiros nem o binário compilado, que contém as credenciais do ESP32.

Este TT foi identificado como **ESP32-D2WD com flash de 2 MB**. O sketch atual remove RMTT_Libs e suporta LEDC nativo dos cores **2.x/3.x**, com TinyGPSPlus 1.0.3 e `FlashSize=2M,PartitionScheme=minimal`. Ver [firmware atual](../../../firmware/tt_gps/README.md) e [duas interfaces](drone-bench-phase1.md). O ensaio histórico abaixo usou core 2.0.17 e mantém os resultados dessa data. A revisão atual foi entretanto validada funcionalmente/fisicamente pelo grupo, incluindo rede, GNSS, vídeo e voo supervisionado.

O TT sincroniza por NTP ou inicializa o relógio com UTC GNSS recente e coerente quando NTP não chega. Sem uma fonte válida, aguarda e regista o motivo no Monitor Série; nunca ignora o certificado TLS.

## Retomar o ensaio

Na raiz, `.\central\iniciar-dashboard.ps1` prepara o PostgreSQL, inicia o backend com `.env`, abre o proxy HTTPS se estiver pronto e inicia o frontend. Para arranque manual, confirmar que o PostgreSQL está disponível e que as portas 3001 e 3443 estão livres. Na pasta `central/backend`, iniciar primeiro a API e depois o proxy em dois terminais:

```powershell
npm run start:tt:console
```

```powershell
npm run start:tt:https
```

Configurar localmente `TT_HTTPS_HOST`, `DRONE_TT_TOKEN_SHA256` e os caminhos do certificado e da chave se forem diferentes dos valores por omissão. Para iniciar o frontend, seguir o [guia do dashboard](../../frontend/README.md#executar).

Usar `Ctrl+C` no lançador, ou nos terminais de cada processo se o arranque tiver sido manual. No Windows, se o `curl.exe` usar Schannel e falhar por revogação neste teste local, a opção `--ssl-no-revoke` suspende essa verificação. Usá-la com `--cacert` e a CA emissora, como no teste do runbook. [Teste HTTPS com curl.exe](../../RUNBOOK-DRONE.md#24-post-gps-ponta-a-ponta-sem-hardware) · [Opção do curl](https://curl.se/docs/manpage.html#--ssl-no-revoke)

## Confirmar dados

Na área do operador, abrir **Drone** e consultar o painel GPS do ESP32 RoboMaster TT. Os mesmos dados estão disponíveis em `GET /api/gps-drones` com sessão de operador. O módulo pode ficar online antes do primeiro fix. A altitude GPS é referida ao nível médio do mar.

No Monitor Série a 115200 baud, `GPS HTTP status: 202` confirma uma nova amostra e `200` uma repetição idempotente. Fechar o Monitor Série antes de outro carregamento, pois ocupa a COM3.

## Primeiro ensaio em 11 de novembro de 2026

O TT usou a rede **Peres**, com ingestão HTTPS em `192.168.1.92:3443` e backend em memória. A central respondeu 202 e publicou atualizações por WebSocket com intervalo observado de 2008 ms. O NMEA chegou sem fix e com zero satélites. O ensaio seguinte passou para PostgreSQL, preservou os dispositivos e incidentes e usou um certificado para o novo endereço emitido pela mesma CA.

