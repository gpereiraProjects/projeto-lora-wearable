# Backend

Backend previsto para receber os *uplinks* da aplicação TTN do projeto por MQTT, descodificar o payload, validar os dados, evitar duplicados, guardar histórico e disponibilizar uma API ao dashboard. Ainda não há implementação nem receção MQTT validada.

A receção e descodificação ficam neste backend; não existe um serviço `ingest` separado. A TTN publica mensagens de subida num tópico da forma `v3/<application-id>@ttn/devices/<device-id>/up`. O cliente MQTT deverá autenticar-se com uma chave **da aplicação**, subscrever apenas os tópicos necessários e processar o JSON recebido. O campo `frm_payload` contém os bytes do payload em Base64; a interpretação desses bytes será definida em [`../../protocol/README.md`](../../protocol/README.md). Usar os metadados de dispositivo, contador e tempo para guardar a origem e evitar alertas duplicados.

Quando houver implementação, documentar aqui a configuração do cliente MQTT, o arranque do serviço, a persistência local e os testes. Usar um ficheiro de exemplo sem credenciais reais. A TTN não substitui a base de dados histórica da central: o armazenamento do Sandbox é temporário. Consultar [a documentação MQTT da TTN](https://www.thethingsindustries.com/docs/integrations/other-integrations/mqtt/) e [`../../docs/gateway.md`](../../docs/gateway.md).

Os testes automáticos desta parte ficam em `central/backend/tests/` quando forem criados.
