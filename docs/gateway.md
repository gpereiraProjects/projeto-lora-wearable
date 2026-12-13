# Gateway SenseCAP e The Things Network

## Estado implementado e evidência disponível

O **SenseCAP M2 Multi-Platform LoRaWAN Indoor Gateway** está registado na **The Things Network (TTN), cluster europeu `eu1`**, com estado **Connected** reportado pelo utilizador. Em 24 de novembro, o ensaio isolado da LILYGO confirmou join OTAA, ACK da sonda FPort 3 e entrega de `RESET_NORMAL` em FPort 4, seguida de confirmação FPort 3 tipo 5 com o mesmo ID. O comando foi enfileirado na consola TTN. [Registo do ensaio](../firmware/tests/teste_lora/README.md#resultados-de-24-de-novembro-de-2026)

| Campo | Estado |
| --- | --- |
| Gateway EUI | `2CF7F11073400154` |
| Versão de firmware do M2 | 0.9.6-7 |
| Banda/plano | TTN: Europe 863–870 MHz, SF9 para RX2 |
| Ligação à TTN | LoRa Basics Station, servidor LNS do cluster `eu1`; estado reportado: Connected. |
| Aplicação TTN e dispositivo de teste | `grupo4-pratica2`, dispositivo `lilygo-teste`. Quatro uplinks GPS/ADXL335 históricos em FPort 1 e, no ensaio de 24 de novembro, sonda, alarme fictício e confirmação em FPort 3. |
| Entrega à central | Receção MQTT/TLS, validação e descodificação FPort 3 implementadas e cobertas por testes; receção no dashboard reportada após associação do DevEUI. O grupo confirmou também o percurso integrado de reposição pelo dashboard e o uplink com fix GPS. [Configuração MQTT](../central/backend/docs/integracao.md) |
| Titularidade e acesso do professor | Segundo o grupo, foi criada uma organização na TTN para adicionar alunos e aplicações sem alterar o gateway; o professor foi adicionado com as permissões atribuídas pela organização. |

## Arquitetura escolhida

`wearable LoRaWAN → M2 → Internet → TTN → integração MQTT → backend da central`

O M2 recebe mensagens LoRaWAN e encaminha-as para a TTN. A TTN identifica e valida os dispositivos registados, processa as mensagens e disponibiliza os dados à aplicação correspondente. O M2 não escolhe o grupo nem um tópico MQTT. A versão M2 Multi-Platform não suporta ligar-se à rede Helium como hotspot; a TTN é uma opção suportada pelo fabricante.

Para permitir o uso do mesmo M2 por várias turmas sem mudar a sua configuração, o gateway fica registado uma vez. Cada grupo deve ter uma **aplicação TTN própria**, com os seus sensores e colaboradores. Os grupos não precisam de acesso de administração ao gateway nem da sua chave de ligação. Um mesmo sensor não deve ser registado simultaneamente em aplicações distintas com o mesmo par JoinEUI/DevEUI.

## Registo e configuração reproduzível

1. Confirmar na etiqueta que o M2 é a variante Multi-Platform **EU868** e instalar a antena. Ligar o gateway à Internet, preferencialmente por Ethernet.
2. Entrar na [consola TTN](https://console.cloud.thethings.network/) e selecionar o cluster `eu1`. Em **Gateways → Register gateway**, introduzir o Gateway EUI, atribuir um Gateway ID único e escolher **Europe 863–870 MHz (SF9 for RX2 – recommended)**.
3. Selecionar ligação autenticada por **LoRa Basics Station** e gerar uma **API key para LNS** com o direito de ligar o gateway ao servidor. Guardar a chave fora do repositório. Neste projeto foi escolhida a ligação direta por LNS, sem CUPS.
4. Na consola local do M2, abrir **LoRa → Channel Plan**, selecionar **EU868** e aplicar. Em **LoRa → LoRa Network**, escolher **Basics Station → LNS Server**.
5. Verificar que o URI completo é `wss://eu1.cloud.thethings.network:8887`. Escolher **TLS server authentication and Client token**. Inserir o certificado de confiança indicado pela TTN no campo *trust* e o valor `Authorization: Bearer <API_KEY_LNS>` no campo *token*. Aplicar a configuração. O texto entre `< >` é apenas um marcador, não uma chave real.
6. Na consola TTN, confirmar **Connected** e consultar **Live data**. A seguir, testar um sensor EU868 registado numa aplicação TTN e verificar os eventos *join* e *uplink*.

O Gateway EUI, o plano de frequências e as credenciais de ativação do sensor têm de corresponder às definições da TTN. Um rádio LoRa ponto a ponto não produz automaticamente tráfego LoRaWAN: a placa do wearable precisa de firmware LoRaWAN compatível.

## Limites e acesso aos dados

- O M2 precisa de acesso à Internet para comunicar com a TTN. Os computadores dos grupos acedem à TTN pela Internet e não precisam de estar na rede local do M2.
- A rede comunitária TTN é adequada a experiências de pequena escala e não oferece garantia de disponibilidade. A política publicada indica até **30 segundos de tempo de transmissão por sensor por dia** e **10 downlinks por sensor por dia**; a quantidade de mensagens possível depende do tempo de rádio de cada uma.
- O firmware agenda **1 minuto em demonstração** e **5 minutos em produção**. O perfil de produção aplica um orçamento adicional de 1250 ms/h e conta pedidos de ACK numa janela de 24 h. O envio pode ser adiado pelo airtime, pela espera de nova tentativa ou pela quota de ACK. Medir `consumed_airtime` e o intervalo entre uplinks com o perfil e o *spreading factor* usados. O dashboard usa a hora do último contacto e o limiar configurado. [Perfis de firmware](../firmware/wearable/README.md#compilar-e-selecionar-o-perfil)
- A sonda, as emergências e a confirmação de reposição pedem ACK LoRaWAN. Os heartbeats periódicos e os cancelamentos são não confirmados. Os downlinks da rede e do operador também contam para a política de utilização da TTN.
- Quando ativada para uma aplicação, a integração de armazenamento do Sandbox retém dados por **24 horas**; a central deve guardar o histórico necessário ao projeto.
- Para MQTT, a TTN publica *uplinks* em tópicos do tipo `v3/<application-id>@ttn/devices/<device-id>/up`. Cada aplicação precisa da sua própria chave de integração. Este projeto recebe os uplinks por MQTT no backend local.

### Medir a taxa de rádio observada

Na consola TTN `eu1`, abrir **Applications → grupo4-pratica2 → End devices → lilygo-teste → Live data** e inspecionar o JSON de vários uplinks. Registar `spreading_factor`, `bandwidth`, `consumed_airtime` e `received_at`. Em 24 de novembro, a sonda usou **SF9BW125** e o alarme e a confirmação usaram **SF7BW125**. O percurso rádio foi validado funcionalmente/fisicamente pelo grupo; esta revisão não acrescenta valores numéricos de `consumed_airtime`. A opção **SF9 for RX2** refere-se à janela de downlink RX2. [Formato de dados da TTN](https://www.thethingsindustries.com/docs/reference/data-formats/) · [Calculadora de tempo de rádio](https://www.thethingsnetwork.org/airtime-calculator)

## Documentação oficial

- [Instalação e consola local do SenseCAP M2](https://wiki.seeedstudio.com/quick_start_with_M2_MP/)
- [Ligação do SenseCAP M2 à TTN](https://wiki.seeedstudio.com/Network/SenseCAP_Network/SenseCAP_M2_Multi_Platform/Tutorial/Connect-M2-Multi-Platform-Gateway-to-The-Things-Network/)
- [LoRa Basics Station LNS na TTN](https://www.thethingsindustries.com/docs/hardware/gateways/concepts/lora-basics-station/lns/)
- [Registo de dispositivos TTN](https://www.thethingsindustries.com/docs/hardware/devices/adding-devices/)
- [Integração MQTT TTN](https://www.thethingsindustries.com/docs/integrations/other-integrations/mqtt/)
- [Política de utilização TTN](https://www.thethingsnetwork.org/forum/t/the-things-network-fair-use-policy/47689)
- [Armazenamento no Sandbox](https://www.thethingsindustries.com/docs/integrations/storage/)

Não guardar neste repositório AppKey, API keys, palavras-passe, certificados privados ou capturas que os mostrem.
