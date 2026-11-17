# Firmware modular do wearable

**Estado em 17-11-2026: código preparado, ainda não compilado, carregado nem ensaiado na LILYGO.** Os quatro uplinks históricos pertencem aos ensaios anteriores; não validam este firmware, os três sensores em conjunto nem um fix GPS. O formatter FPort 3 foi verificado apenas com dados sintéticos em Node.js.

## Abrir e configurar

Abrir `src.ino` nesta pasta no Arduino IDE. Dependências previstas: plataforma Arduino-ESP32, RadioLib, TinyGPS++, Adafruit GFX e Adafruit SSD1306. É necessário ter um `credentials.h` **local** em `src/headers/` com `TTN_JOIN_EUI`, `TTN_DEV_EUI` e `TTN_APP_KEY`. Existe um exemplo sem segredos em [`src/headers/credentials_template.h`](src/headers/credentials_template.h); a cópia local das credenciais do ensaio continua ignorada pelo Git. Nunca publicar o conteúdo ou limpar a NVS sem considerar o histórico DevNonce na TTN.

Esta pasta contém apenas o sketch [`src.ino`](src.ino) e este README na raiz. Os `.h` ficam em [`src/headers/`](src/headers/), os `.cpp` em [`src/cpp/`](src/cpp/) e os `.js` em [`js/`](js/). A segunda pasta `src` é necessária porque o [Arduino compila recursivamente o código dentro dela](https://docs.arduino.cc/arduino-cli/sketch-specification/#src-subfolder); os `.js` servem para o formatter TTN e testes locais, não para o ESP32.

As constantes e os GPIO ficam em [`src/headers/config.h`](src/headers/config.h). Cada sensor tem um módulo próprio (`accelerometer`, `ecg`, `gps`). `events` controla estados, botão, buzzer e prioridade; `lorawan` gere OTAA, nonces e filas; `payload` codifica FPort 3; `display` mostra diagnóstico. O contrato binário está em [`../../protocol/README.md`](../../protocol/README.md).

Os identificadores criados pelo projeto (funções, variáveis, tipos e constantes) usam português de Portugal sem acentos, para serem fáceis de ler no código. Os nomes dos ficheiros mantêm-se. `setup`, `loop`, `decodeUplink`, as APIs das bibliotecas e os campos do payload TTN conservam os nomes exigidos pelas respetivas interfaces. Para testar o formatter localmente, executar `node firmware/src/js/test_formatter.js` a partir da raiz do repositório.

## Estados e tempos

1. Ao receber alimentação, o ESP32 arranca, inicializa OLED/botão e espera **um clique seguido de nova pressão de 1,5 s** para ativar a monitorização. Isto é espera lógica, não corte de alimentação.
2. Após a ativação, ECG, ADXL335 e GPS começam a ser amostrados em tarefas FreeRTOS. O ECG usa uma notificação periódica de 5 ms, o ADXL335 uma tarefa a 10 ms e o GPS uma UART com buffer de 1024 bytes. As leituras ADC são coordenadas por mutex. Os primeiros 10 s fornecem diagnóstico ECG e referência inicial experimental. O OLED mostra presença de amostras ADXL335, qualidade ECG, fix GPS, estado TTN e `CAL:PEND` enquanto a calibração física não for feita; `ACC:OK` só confirma amostragem recente. Falta medir as cadências reais e lacunas sob rádio.
3. No estado normal, o botão único gera **SOS manual imediato e sem cancelamento**. Uma queda experimental ou alteração cardíaca experimental inicia uma suspeita local com buzzer **0,5 s ligado / 1 s desligado**. A pressão para cancelar tem de começar antes de 7 s e continuar 2,5 s. Enquanto está premido, a decisão fica suspensa até completar ou soltar. O cancelamento gera uplink auditável, mesmo sem alerta prévio no dashboard.
4. Se não houver cancelamento, o firmware põe a emergência automática na fila de rádio. SOS manual e emergência automática tocam `...---...` uma vez e depois **1 s ligado / 5 s desligado**. O buzzer pára **30 s após ativar a emergência**; não encerra o incidente nem confirma entrega.
5. Heartbeat a cada **30 minutos**, com média das estimativas BPM válidas desde o último envio aceite localmente pelo rádio e última localização recente ou GPS inválido. A média é calculada imediatamente antes da tentativa e só reiniciada após êxito local; isto não confirma receção na TTN. A fila envia primeiro emergências, depois cancelamentos e por fim heartbeat. São uplinks **não confirmados**; `sendReceive(..., false)` ainda aguarda as janelas RX1/RX2 próprias de LoRaWAN Class A, mas não pede ACK de aplicação. Falhas locais de envio são reavaliadas após 60 s com o mesmo `event_id`; duplicados são possíveis e o backend terá de os tratar. Tentativas OTAA falhadas usam espera crescente de 2 min até 1 h, preservando DevNonce na NVS.

Depois de um SOS ou alarme automático, o estado local fica em emergência até reiniciar o wearable. O botão não cancela SOS nem emergências já ativadas. Heartbeats continuam. Sem fix GPS ou ECG válido, esses campos são marcados inválidos; a ausência de sensor não impede o SOS manual. Se a rede não estiver disponível, o alerta local funciona e a fila aguarda OTAA. Um uplink pedido ao rádio **não prova receção pela TTN ou pelo dashboard**.

As filas em RAM têm capacidade limitada (8 emergências, 8 cancelamentos e 1 heartbeat substituível); existe apenas uma posição local adicional para um evento que não coube. Uma indisponibilidade prolongada da rede ou muitos eventos seguidos podem perder eventos. Não há armazenamento persistente de mensagens para retransmitir após reinício; isto tem de ser avaliado no ensaio de fiabilidade.

## Algoritmos experimentais

- ADXL335: converter mV para g por eixo usando alimentação nominal de 3,3 V, zero nominal de 1,65 V e sensibilidade nominal de 330 mV/g. Calcular SVM; procurar `<0,5 g` durante 80 ms, impacto `>=2,3 g` em até 500 ms e cerca de 3 s de pouca variação nos eixos. Estes valores **não são uma calibração** da placa nem uma deteção validada de queda. Confirmar montagem, tensão, seis orientações e falsos alarmes antes de confiar nos eventos.
- SEN0213: amostragem alvo 200 Hz, qualidade básica por janela, deteção experimental de picos e BPM. Os primeiros 10 s com sinal aceite e pouca atividade formam referência provisória; alteração persistente de 35 BPM ou dispersão relativa de intervalos entre batimentos durante 15 s pode gerar suspeita apenas com sinal aceite e pouca atividade pelo ADXL335. Estes limiares são configuráveis e **não diagnosticam arritmia**. Movimento e elétrodos soltos podem gerar falsos positivos/negativos; esta regra pode também deixar de detetar alterações durante trabalho físico. Comparar com referência independente.
- GPS: dados NMEA pela UART a 9600 baud; fix marcado válido apenas se a posição tiver até 10 s. Hora UTC do GPS só entra no payload se estiver disponível. A TTN fornece separadamente a hora de receção.

## Verificação pendente

Confirmar revisão física da placa, ligações e alimentação da powerbank ou Li-Po protegida; testar GPIO4/34/39 e GPIO36 com rádio ativo; confirmar tipo/corrente do buzzer e eventual transistor; compilar e carregar; observar `ecg_hz`, `ecg_gaps`, `acc_hz`, `acc_gaps`, `nmea_delta`, `nmea_err`, GPS e OTAA no Monitor Série. Repetir o arranque sem limpar a NVS e confirmar DevNonce novo. Ensaiar sequências do botão, temporizações do buzzer, movimento controlado, sinal ECG e FPort 3 na TTN. Testar o decoder no backend antes de afirmar entrega no dashboard. Consultar [`../../docs/validation.md`](../../docs/validation.md).

Não ligar os elétrodos a uma pessoa quando o circuito estiver ligado diretamente a PC ou equipamento de bancada sem isolamento adequado. O SEN0213 é para ensaio experimental, não diagnóstico médico.
