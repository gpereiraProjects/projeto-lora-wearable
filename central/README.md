# Central

## Arranque principal e configuração única

Na raiz do projeto, executar `.\central\iniciar-dashboard.ps1`; acrescentar `-Demo` para forçar apenas `STORAGE=memory`, sem `.env.demo`. O drone integra o dashboard e segue a configuração de `central/backend/.env`, tal como TTN, SITL, Tello e HTTPS. Num checkout novo, copiar `central/backend/.env.example` para `.env` nesse diretório, sem sobrescrever configuração existente.

O lançador dá precedência ao `.env` sobre o ambiente herdado; os overrides de armazenamento, endereço local e proxy são aplicados depois. As flags de voo omitidas ficam desativadas. `COOKIE_SECURE` controla cookies HTTPS e `WEB_ORIGINS` as origens autorizadas. Hash GPS, hotspot ou TLS indisponíveis impedem apenas o proxy HTTPS, com avisos. As restrições do SITL mantêm-se. Não são necessários flags de seleção de perfil drone.

Central em Node.js e React. O técnico inicia e acompanha trabalhos. O operador regista wearables, gere tipos de trabalho, acompanha incidentes e pode executar uma simulação empresarial com relatório Excel. O backend recebe uplinks FPort 3 por MQTT e enfileira `RESET_NORMAL` pela API HTTPS da TTN. [Estado de validação](../docs/validation.md)

- [Backend](backend/README.md) para API, contas, regras de associação, simulação e persistência.
- [Frontend](frontend/README.md) para os percursos de operador e técnico.
- [Runbook do drone](RUNBOOK-DRONE.md) para preparar, testar e encerrar GPS/HTTPS, dashboard e DJI Tello em bancada ou voo supervisionado.

## Estado funcional e evidência

API, WebSocket autenticado, associação de wearables, prazos, histórico, simulação/Excel e fila offline do técnico estão implementados, com testes nos respetivos módulos. O drone integra GPS HTTPS, SDK Tello, vídeo e execução SITL opcional. O grupo validou fisicamente a revisão atual do Tello/RoboMaster TT, incluindo rede, GNSS, vídeo e voo supervisionado, e o percurso integrado LoRaWAN/TTN com reposição pelo dashboard. A única validação ainda em aberto é a autonomia real em bateria. Consultar [validação consolidada](../docs/validation.md).

## Arranque com o Docker

No PowerShell, executar a partir da raiz do projeto:

```powershell
.\central\iniciar-dashboard.ps1
```

1. O script verifica se as portas 3001 e 5173 estão livres. Confirma que o Docker utiliza um motor local com contentores Linux e verifica o Docker Compose, o Node.js 22.12+ e o npm. Se faltar uma dependência ou o Compose estiver indisponível, pede autorização para instalar ou atualizar pelo WinGet.
2. Instala as dependências npm em falta. Verifica a configuração da base, pede confirmação se for preciso criar o contentor e arranca o contentor existente se estiver parado. O PostgreSQL 17 fica em `127.0.0.1:55432`.
3. A API arranca na porta 3001 e aplica as migrações. O backend lê sempre `backend/.env`, incluindo as opções do drone. Se ainda não houver operador, o script oferece a criação da conta. [Contas](backend/README.md#executar-com-postgresql)
4. Valida a configuração GPS: `TT_HTTPS_HOST`, os ficheiros `TT_TLS_KEY`/`TT_TLS_CERT` (omissões `.tt-tls/server.key` e `.tt-tls/server.pem`) e a porta `TT_HTTPS_PORT` (omissão 3443). Inicia `npm run start:tt:https` e confirma a porta à escuta. Se o IP do hotspot não estiver ativo ou o proxy não puder arrancar, avisa e mantém o restante dashboard disponível.
5. Inicia o frontend, confirma o Vite e o proxy da API e abre `http://127.0.0.1:5173/`. O resumo inclui os endpoints ativos do backend e do GPS HTTPS.

Se o `DATABASE_URL` apontar para outra base, o script pede confirmação para usar o endereço do Docker apenas nessa execução. Com `Ctrl+C`, termina as árvores de processos do frontend, proxy GPS e backend iniciadas pelo lançador, incluindo os filhos do npm. O PostgreSQL e o volume de dados ficam no Docker. Não é necessário um script de paragem separado; manter o terminal do lançador aberto.

Para verificar a configuração sem iniciar serviços, instalar dependências ou contactar hardware:

```powershell
.\central\iniciar-dashboard.ps1 -ValidateOnly
```

### Diagnóstico pré-hardware do drone

Na raiz do projeto, executar no PowerShell:

```powershell
.\central\verificar-drone.ps1
```

Apresenta `OK` / `AVISO` / `ERRO` para o IP do hotspot, ficheiros TLS, `TELLO_FFMPEG -version`, interface direta `192.168.10.x` e correspondência com `TELLO_BIND`, salvaguardas, regras de entrada da Firewall (TCP HTTPS, UDP 8890/vídeo) e portas COM. Caminhos relativos são resolvidos a partir de `central/backend`; as portas por omissão são 3443 e 11111. Se o IP do adaptador diferir, indica a linha `TELLO_BIND=<IPv4>` a atualizar manualmente. Destaca `TELLO_FLIGHT_ENABLED=true` como aviso.

É apenas leitura: não inicia serviços, não contacta o Tello, não altera ficheiros/flags e não mostra tokens ou hashes. Executa apenas o binário FFmpeg configurado com `-version`, com limite de 10 segundos. Não requer elevação; consultas indisponíveis da Firewall/COM aparecem como aviso. Regras encontradas não garantem conectividade: dependem também dos perfis e âmbitos aplicáveis. A ausência do hotspot/USB é normal antes de ligar o hardware. Código de saída `1` quando há erros; `0` com apenas OK/avisos.

Se o PostgreSQL existente for de outra versão principal, o script interrompe o arranque e pode mostrar instruções. A migração exige uma cópia lógica feita com o servidor de origem e um restauro validado numa instância PostgreSQL 17. [Migração do PostgreSQL](https://www.postgresql.org/docs/17/upgrading.html)

Usa `-Demo` para uma sessão em memória, sem Docker, e `-NoBrowser` para arrancar sem abrir o navegador. Os filtros **Real**, **Simulação** e **Ambos** controlam os dados apresentados. A receção de uplinks exige configuração MQTT no backend. [Configuração MQTT](frontend/README.md#receber-dados-reais-da-ttn-por-mqtt) · [Classe C e RESET_NORMAL](backend/TTN_DOWNLINK.md)
