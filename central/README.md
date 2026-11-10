# Central

Central prevista para receber dados da aplicação deste projeto na The Things Network (TTN), guardar medições e alertas e apresentar o estado do wearable. O SenseCAP M2 já aparece como **Connected** na TTN e quatro uplinks chegaram à aplicação, mas a receção desses dados pela central ainda está por implementar e testar.

- [`backend/`](backend/): receção, descodificação, API e persistência.
- [`dashboard/`](dashboard/): interface do operador.

Foi escolhida a integração **MQTT da TTN** como caminho previsto para os *uplinks*. Os passos de arranque serão preenchidos quando as tecnologias do backend forem escolhidas. O formato partilhado dos dados pertence a [`../protocol/`](../protocol/), não a uma cópia nesta pasta. Ver a ligação do gateway e os limites da TTN em [`../docs/gateway.md`](../docs/gateway.md).
