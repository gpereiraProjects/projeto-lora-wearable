# Backend

Responsável por receber mensagens do servidor de rede LoRaWAN, descodificar o payload, validar os dados, evitar duplicados, guardar histórico e disponibilizar a API ao dashboard.

A receção e descodificação ficam neste backend; não existe um serviço `ingest` separado. Quando houver implementação, documentar aqui como configurar o acesso ao servidor de rede, iniciar o serviço e executar os testes. Usar um ficheiro de exemplo para configuração, sem credenciais reais.

Os testes automáticos desta parte ficam em `central/backend/tests/` quando forem criados.
