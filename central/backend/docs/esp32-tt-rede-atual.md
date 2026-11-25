# Rede atual do ESP32 — 18/11/2026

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

As instâncias já estão a correr; não iniciar cópias adicionais nas mesmas portas. O dashboard continua em `http://localhost:5173`.

A configuração privada tem o nome e a palavra-passe da rede; as credenciais não foram incluídas neste relatório. HTTP permanece desativado. O novo certificado foi emitido para 10.12.151.68 usando a mesma CA que o firmware já reconhece.

Numa nova mudança de rede, verificar o SSID e a palavra-passe, o IP do PC, a configuração de escuta HTTPS e o certificado desse IP. Trocar apenas o SSID pode ligar o Wi-Fi, mas deixar o destino HTTPS inacessível. Esta atualização substitui os endereços e as instruções de demonstração em memória do ensaio de 11/11.
