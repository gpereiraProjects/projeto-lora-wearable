# Central

Central em Node.js e React. O técnico inicia e acompanha trabalhos. O operador regista wearables, gere tipos de trabalho, acompanha incidentes e pode executar uma simulação empresarial com relatório Excel. O backend recebe uplinks FPort 3 por MQTT e enfileira `RESET_NORMAL` pela API HTTPS da TTN. [Estado de validação](../docs/validation.md)

- [Backend](backend/README.md) para API, contas, regras de associação, simulação e persistência.
- [Frontend](frontend/README.md) para os percursos de operador e técnico.

## Arranque com o Docker

No PowerShell, executar a partir da raiz do projeto:

```powershell
.\central\iniciar-dashboard.ps1
```

1. O script verifica se as portas 3001 e 5173 estão livres. Confirma que o Docker utiliza um motor local com contentores Linux e verifica o Docker Compose, o Node.js 22.12+ e o npm. Se faltar uma dependência ou o Compose estiver indisponível, pede autorização para instalar ou atualizar pelo WinGet.
2. Instala as dependências npm em falta. Verifica a configuração da base, pede confirmação se for preciso criar o contentor e arranca o contentor existente se estiver parado. O PostgreSQL 17 fica em `127.0.0.1:55432`.
3. A API arranca na porta 3001 e aplica as migrações. Se ainda não houver uma conta de operador utilizável, o script oferece a sua criação. Depois de iniciar sessão como operador, podes criar contas em **Técnicos → + Técnico**. [Contas](backend/README.md#executar-com-postgresql)
4. O script confirma a resposta do Vite e do proxy da API e abre `http://127.0.0.1:5173/`.

Se o `DATABASE_URL` apontar para outra base, o script pede confirmação para usar o endereço do Docker apenas nessa execução. Com `Ctrl+C`, termina o backend e o frontend que o script iniciou. O PostgreSQL e o volume de dados ficam no Docker.

Se o PostgreSQL existente for de outra versão principal, o script interrompe o arranque e pode mostrar instruções. A migração exige uma cópia lógica feita com o servidor de origem e um restauro validado numa instância PostgreSQL 17. [Migração do PostgreSQL](https://www.postgresql.org/docs/17/upgrading.html)

Usa `-Demo` para uma sessão em memória, sem Docker, e `-NoBrowser` para arrancar sem abrir o navegador. Os filtros **Real**, **Simulação** e **Ambos** controlam os dados apresentados. A receção de uplinks exige configuração MQTT no backend. [Configuração MQTT](frontend/README.md#receber-dados-reais-da-ttn-por-mqtt) · [Classe C e RESET_NORMAL](backend/TTN_DOWNLINK.md)
