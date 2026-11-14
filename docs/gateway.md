# Gateway SenseCAP e The Things Network

## Estado confirmado e pendente

O equipamento é um **SenseCAP M2 Multi-Platform LoRaWAN Indoor Gateway**. Foi registado na **The Things Network (TTN), cluster europeu `eu1`**, e o utilizador confirmou que aparece como **Connected** na consola TTN. Capturas posteriores mostram a aceitação do pedido OTAA da LILYGO, a receção de um pedido de join pelo SenseCAP e o envio de um downlink. Quatro uplinks de dados do ensaio GPS/ADXL335 chegaram à TTN; ainda falta confirmar o uplink `TEST` do ensaio de rádio separado e testar a entrega à central. As confirmações baseiam-se no estado e nas capturas partilhadas pelo utilizador; os logs não estão guardados neste repositório.

| Campo | Estado |
| --- | --- |
| Gateway EUI | `2CF7F11073400154` |
| Versão de firmware do M2 | 0.9.6-7 |
| Banda/plano | TTN: Europe 863–870 MHz, SF9 para RX2 |
| Ligação à TTN | LoRa Basics Station, servidor LNS do cluster `eu1`; estado reportado: Connected. |
| Aplicação TTN e dispositivo de teste | `grupo4-pratica2`, dispositivo `lilygo-teste`: pedido OTAA aceite e quatro uplinks GPS/ADXL335 recebidos. O uplink `TEST` do ensaio de rádio separado continua por confirmar. |
| Entrega à central | Integração MQTT da TTN prevista; ainda não implementada nem testada. |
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
- O firmware final usa inicialmente **um heartbeat a cada 30 minutos**, ainda sujeito à medição de `consumed_airtime` nos uplinks reais. Deve caber no orçamento com margem para joins, emergências e cancelamentos; um *spreading factor* elevado pode tornar necessário aumentar o intervalo. O dashboard deve mostrar a hora do último contacto e assinalar a ausência de novos heartbeats. Esta limitação impede assumir vigilância com atualização frequente na rede comunitária.
- Evitar mensagens frequentes e confirmações (*confirmed uplinks*) em todos os envios. SOS e queda devem usar mensagens pequenas e um ritmo compatível com LoRaWAN e com a política TTN.
- Quando ativada para uma aplicação, a integração de armazenamento do Sandbox retém dados por **24 horas**; a central deve guardar o histórico necessário ao projeto.
- Para MQTT, a TTN publica *uplinks* em tópicos do tipo `v3/<application-id>@ttn/devices/<device-id>/up`. Cada aplicação precisa da sua própria chave de integração. A aplicação também pode usar webhook HTTP, se for preferível.

### Medir a taxa de rádio observada

Na consola TTN `eu1`, abrir **Applications → grupo4-pratica2 → End devices → lilygo-teste → Live data**, selecionar um *uplink* e inspecionar o JSON. Registar o *spreading factor* (`spreading_factor`), a largura de banda (`bandwidth`), `consumed_airtime` e a hora `received_at`. Repetir em vários uplinks: a taxa pode variar. O **SF9 for RX2** configurado no gateway refere-se à janela de receção de *downlink*, não demonstra a taxa dos uplinks. As capturas guardadas até agora não documentam `spreading_factor` nem `consumed_airtime`, pelo que ainda não há taxa observada registada neste projeto. Ver [formato de dados da TTN](https://www.thethingsindustries.com/docs/reference/data-formats/) e [calculadora de tempo de rádio](https://www.thethingsnetwork.org/airtime-calculator).

## Documentação oficial

- [Instalação e consola local do SenseCAP M2](https://wiki.seeedstudio.com/quick_start_with_M2_MP/)
- [Ligação do SenseCAP M2 à TTN](https://wiki.seeedstudio.com/Network/SenseCAP_Network/SenseCAP_M2_Multi_Platform/Tutorial/Connect-M2-Multi-Platform-Gateway-to-The-Things-Network/)
- [LoRa Basics Station LNS na TTN](https://www.thethingsindustries.com/docs/hardware/gateways/concepts/lora-basics-station/lns/)
- [Registo de dispositivos TTN](https://www.thethingsindustries.com/docs/hardware/devices/adding-devices/)
- [Integração MQTT TTN](https://www.thethingsindustries.com/docs/integrations/other-integrations/mqtt/)
- [Política de utilização TTN](https://www.thethingsnetwork.org/forum/t/the-things-network-fair-use-policy/47689)
- [Armazenamento no Sandbox](https://www.thethingsindustries.com/docs/integrations/storage/)

Não guardar neste repositório AppKey, API keys, palavras-passe, certificados privados ou capturas que os mostrem.
