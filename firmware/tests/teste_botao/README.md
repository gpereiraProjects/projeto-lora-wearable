# Teste do botão do wearable

O sketch [`teste_botao.ino`](teste_botao.ino) usa o [módulo do botão do wearable](../../wearable/src/cpp/button.cpp). Permite verificar a leitura do botão, o cancelamento de uma suspeita por pressão prolongada e o SOS manual por três cliques. A suspeita é simulada e o resultado de cada ação aparece no Monitor Série.

## Montagem

Usa a LILYGO LoRa32, um botão momentâneo normalmente aberto, dois fios e um cabo USB de dados. Com a placa desligada, liga um terminal do botão ao **GPIO13** e o outro ao **GND**, de acordo com a [pinagem do wearable](../../../hardware/wiring.md).

O firmware ativa a resistência interna com `INPUT_PULLUP`. Com o botão solto, o GPIO13 lê `HIGH`. Ao premir, o botão liga o pino à massa e a leitura passa a `LOW`.

Se o botão tátil quadrado tiver quatro pernas, começa por dois cantos diagonalmente opostos. Sem multímetro, confirma o par pelo Monitor Série. Uma pressão e uma libertação devem gerar duas mensagens distintas. Se não aparecerem, desliga a placa, mantém um dos fios no mesmo terminal e muda o outro para outra perna. Repete a verificação usando apenas **GPIO13** e **GND**.

## Preparação

1. No Arduino IDE, abre [`teste_botao.ino`](teste_botao.ino) na pasta original do projeto. Seleciona o perfil da LILYGO e a respetiva porta e faz **Upload**. No ensaio, o Monitor Série identificava a placa como `TTGO LoRa32-OLED` na porta `COM4`.
2. Abre o **Monitor Série a 115200 baud**. No arranque, o sketch escreve `Botao GPIO 13, ativo em LOW.`
3. Prime e solta o botão uma vez. Confirma `Pressao reconhecida.` ao premir e `Botao solto apos ... ms de pressao estabilizada.` ao soltar.

Os tempos do ensaio vêm da [configuração do wearable](../../wearable/src/headers/config.h). O antirressalto exige **35 ms** de estabilidade. O comando `j` abre uma janela de **7 s**, durante a qual deve começar uma pressão contínua de **2 s** para cancelar a suspeita. Para o SOS, cada clique conta ao soltar uma pressão inferior a **2 s**. Entre duas libertações consecutivas podem decorrer até **700 ms**.

## Procedimento

Em cada teste de suspeita, começa com o botão solto. Envia `j` e toma como referência a mensagem `Suspeita simulada. Janela de cancelamento aberta.` Aguarda o desfecho antes de iniciar o ensaio seguinte.

| Cenário | Ação | Resultado esperado no Monitor Série |
| --- | --- | --- |
| Pressão prolongada dentro da janela | Envia `j`, prime nos primeiros segundos e mantém o botão premido por cerca de **2,5 s**. | `Suspeita cancelada apos ... ms de pressao.` enquanto o botão ainda está premido. |
| Pressão curta | Envia `j`, prime durante cerca de **1 s**, solta e aguarda o fim da janela. | O sketch regista a libertação e apresenta `Janela terminou sem cancelamento. O firmware ativaria a emergencia.` |
| Pressão iniciada perto do fim da janela | Envia `j`, espera cerca de **6 s** e mantém o botão premido por **2,5 s**. | Aos **7 s**, aparece `Janela terminou com pressao iniciada a tempo. A aguardar conclusao.` O cancelamento aparece quando a pressão contínua atinge **2 s**. |
| SOS manual | Fora da janela, faz **três cliques rápidos**, soltando o botão entre eles. | `SOS manual reconhecido (tres cliques).` ao soltar o terceiro clique. |

## Resultados de 24 de novembro de 2026

**O ensaio passou em bancada.** O Monitor Série confirmou a montagem e os quatro cenários do procedimento.

| Ensaio | Resultado observado |
| --- | --- |
| Premir e soltar | O sketch registou libertações após **170 ms**, **1680 ms** e **2250 ms** de pressão estabilizada. |
| Pressão prolongada dentro da janela | A janela abriu às **17:07:18.075**. A pressão foi reconhecida às **17:07:21.117** e a suspeita foi cancelada após **2000 ms**. O botão foi solto mais tarde, após **5840 ms** de pressão total. |
| Pressão curta | O botão foi solto após **800 ms**. A janela abriu às **17:08:35.863** e terminou sem cancelamento às **17:08:42.859**. |
| Pressão iniciada perto do fim da janela | A pressão começou cerca de **5,15 s** após a abertura. A janela expirou enquanto o botão ainda estava premido. O sketch aguardou e cancelou a suspeita após **2000 ms** de pressão. |
| SOS manual | Foram reconhecidas duas sequências de três cliques, às **17:09:02.286** e **17:09:07.870**. As pressões registadas foram de **120, 100 e 60 ms** na primeira sequência e de **120, 90 e 50 ms** na segunda. |

Excerto do Monitor Série para a pressão iniciada perto do fim da janela:

```text
17:08:47.450 -> Suspeita simulada. Janela de cancelamento aberta.
17:08:52.604 -> Pressao reconhecida.
17:08:54.446 -> Janela terminou com pressao iniciada a tempo. A aguardar conclusao.
17:08:54.617 -> Suspeita cancelada apos 2000 ms de pressao.
17:08:56.377 -> Botao solto apos 3790 ms de pressao estabilizada.
```

As durações de pressão acima são as reportadas pelo firmware. As horas do Monitor Série identificam os eventos do ensaio.
