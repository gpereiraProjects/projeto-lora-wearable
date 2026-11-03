# Firmware do wearable

Esta pasta contém o código da única placa ESP32/LoRa usada no trabalhador. A segunda placa fica de reserva e pode ser usada em testes de diagnóstico.

## Funções previstas

- Ler MPU6050, AD8232, GSR e botões.
- Assinalar leituras cardíacas inválidas.
- Detetar possível queda por impacto seguido de imobilidade e permitir cancelamento.
- Dar prioridade ao botão SOS.
- Preparar e enviar mensagens LoRaWAN segundo [`../protocol/README.md`](../protocol/README.md).
- Controlar LED e buzzer.

O código-fonte ficará em `src/`. Quando a ferramenta de desenvolvimento for escolhida, acrescentar aqui os passos exatos para instalar dependências, compilar, configurar credenciais localmente e carregar a placa. Não guardar credenciais reais no Git.

Os testes automáticos específicos do firmware, quando existirem, ficam em `firmware/test/`.
