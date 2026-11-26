# Leitura isolada do ECG SEN0213

Este sketch histórico usa GPIO34 e um algoritmo próprio. Para verificar o módulo ECG atual no GPIO36 e consultar as medições de 25 de novembro, seguir o [teste ECG do wearable](../teste_ecg/README.md).

[`ECG.ino`](ECG.ino) é o sketch isolado fornecido pelo grupo para experimentar o sinal analógico do DFRobot SEN0213. Lê o ADC no GPIO34, tenta amostrar a 200 Hz, estima BPM por picos e apresenta ADC e BPM no Monitor Série a 115200 e no OLED. **Não envia dados por LoRaWAN.** Não há registos de compilação, medições na placa ou comparação do BPM com uma referência neste repositório.

O GPIO34 deste sketch coincide com o eixo Y do ADXL335 no [ensaio conjunto](../tres_sensores_ttn/README.md). No ensaio conjunto, o ECG foi atribuído provisoriamente ao GPIO32. Confirmar as ligações e os níveis elétricos antes de usar qualquer dos dois sketches; não ligar ambos os sinais ao mesmo pino.

Para abrir este ficheiro diretamente no Arduino IDE, colocar o sketch numa pasta chamada `ECG` ou fazer coincidir o nome do ficheiro principal com o da pasta. O cálculo de BPM e os critérios de qualidade são experimentais: uma leitura plausível não valida, por si só, o sinal cardíaco. Não ligar uma pessoa aos elétrodos enquanto a placa estiver ligada diretamente a um PC ou equipamento de bancada sem isolamento adequado.
