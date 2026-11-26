# Última rede registada do RoboMaster TT — 18 de novembro de 2026

- Wi-Fi: **Xiaomi 13T**, em 2,4 GHz.
- Central HTTPS: `https://10.12.151.68:3443/api/ingest/drones/drone-tt-01/gps`.
- Firmware compilado e carregado na COM3 com core 2.0.17, flash 2 MB e partições Minimal.
- TT confirmado **online**, com hora sincronizada e respostas HTTPS `202`.
- GPS recebe NMEA, mas ainda estava sem fix e com 0 satélites na verificação.
- A central usa **PostgreSQL**; dispositivos e incidentes anteriores foram preservados.
- A API continua limitada a `127.0.0.1:3001`. Só a entrada de ingestão GPS está disponível por HTTPS no IP da rede.

Para iniciar futuramente, na pasta `central/backend`, em duas janelas separadas:

```powershell
node --env-file=.env.drone-tt src/index.js
```

```powershell
npm run start:tt:https
```

No ensaio, a API escutava em `127.0.0.1:3001`, a ingestão HTTPS na porta 3443 e o dashboard em `http://localhost:5173`. Antes de retomar, verificar se os serviços já estão ativos nessas portas.

A configuração privada tem o nome e a palavra-passe da rede; as credenciais não foram incluídas neste relatório. HTTP permanece desativado. O novo certificado foi emitido para 10.12.151.68 usando a mesma CA que o firmware já reconhece.

Numa mudança de rede, verificar SSID, credenciais locais, IP do PC, configuração de escuta HTTPS e certificado desse IP. Esta configuração sucedeu ao [ensaio de 11 de novembro](esp32-tt-https.md).
