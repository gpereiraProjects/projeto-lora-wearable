# Requisitos

## Âmbito acordado

Um wearable monitoriza um trabalhador. Usa ADXL335 para movimento e possíveis quedas, DFRobot SEN0213 para sinal ECG analógico, NEO-M8N para posição, um botão momentâneo, OLED e avisador eletromagnético ativo **TMB12A05 no GPIO23**, selecionado para a montagem final. A LILYGO LoRa V1.3 ESP32/SX1276 comunica por LoRaWAN através do SenseCAP M2 e da TTN. A central recebe uplinks por MQTT, mantém histórico e permite ao operador acompanhar e repor o wearable após uma emergência.

Não há GSR, SpO₂ nem radar mmWave nesta versão. O apoio por Tello já está integrado por SDK/estado/vídeo, separado do adaptador ArduPilot SITL. O voo físico exige ativação explícita e verificações próprias; o grupo confirmou os ensaios físicos da revisão atual, incluindo rede, GNSS, vídeo e voo supervisionado.

## Requisitos funcionais

| ID | Requisito | Evidência de aceitação |
| --- | --- | --- |
| R01 | Durante o arranque, em estado normal ou durante uma suspeita, três cliques consecutivos geram SOS independentemente das leituras dos sensores. | SOS aparece na central com hora e identificação do wearable. |
| R02 | O wearable confirma uma queda pelo V2.1a: 18 features, 200 amostras, passo 25, pico >=2 g no índice 55–140, limiar 0,50 e duas janelas positivas. A heurística de impacto/imobilidade é fallback para ML indisponível/inválido/expirado. | Calibração instalada e ensaios físicos em sombra/ativo reportados pelo grupo, incluindo rejeição dos movimentos descritos e deteção de queda; ver `validation.md`. |
| R03 | Durante a suspeita automática, uma pressão contínua de 2 s iniciada dentro da janela de 7 s cancela a suspeita. | A central regista o cancelamento sem abrir emergência. O teste inclui uma pressão iniciada dentro da janela e concluída depois dos 7 s. O botão deixa de cancelar quando a emergência está ativa. |
| R04 | O ECG permite estimar BPM quando o sinal tem qualidade suficiente. | Leitura válida e leitura inválida distinguíveis na central. |
| R05 | O GPS fornece posição apenas quando existe fix válido; sem fix, a posição é marcada como indisponível. | Coordenadas plausíveis e estado de validade verificados no Monitor Série e no uplink correspondente. |
| R06 | O wearable envia dados por LoRaWAN através do SenseCAP M2 e da TTN. | Join e uplink observados na TTN; mensagem recebida e descodificada pela central. |
| R07 | A central guarda histórico e apresenta estado e alertas. | Medições e eventos consultáveis no dashboard. |
| R08 | A central indica ausência de contacto e evita alertas duplicados. | Ensaios de falha e duplicação registados. |
| R09 | Uma emergência ativa persiste após reinício. O operador solicita a reposição através de `RESET_NORMAL` em FPort 4. | A placa em Classe C recebe o comando, volta à Classe A e envia FPort 3 tipo 5 com o mesmo ID. A central marca a reposição como confirmada e o operador encerra o incidente separadamente. |
| R10 | O técnico inicia um trabalho com tipo, local, coordenadas e duração. A sessão pode começar sem wearable e a central calcula as atribuições por proximidade com heartbeats elegíveis. | O dashboard associa automaticamente quando a solução ótima é única. As atribuições ambíguas ficam pendentes de confirmação pelo operador. |
| R11 | O operador gere os tipos de trabalho e acompanha prazos e incidentes. | Uma opção nova fica disponível no formulário do técnico. Um prazo ultrapassado gera um alerta associado ao trabalho, incluindo quando ainda não tem wearable. |
| R12 | O operador pode executar uma simulação empresarial, identificar a origem dos dados e exportar os resultados. | Os filtros mostram os registos esperados. Ao terminar o ensaio, a central gera o Excel e limpa os dados operacionais do ensaio. |

O [firmware modular](../firmware/wearable/README.md) agenda o heartbeat a cada 1 minuto em demonstração ou 5 minutos em produção, com envio sujeito ao orçamento de rádio. O buzzer é intermitente durante a suspeita, emite SOS em Morse na emergência e silencia aos 30 s, com o incidente ainda ativo. O ADXL335 já usa calibração medida e o V2.1a está em modo 2, com trace 0. Os ensaios físicos reportados não estabelecem cobertura ampla de utilizadores, sensibilidade a quedas muito amortecidas ou exatidão clínica do ECG.

Os intervalos de transmissão devem respeitar os [limites da rede comunitária TTN](gateway.md#limites-e-acesso-aos-dados). A sonda, as emergências e a confirmação de reposição pedem ACK LoRaWAN. O modo `-Demo` da central guarda o estado em memória. Para histórico entre reinícios, usar PostgreSQL. [Evidências e limites de validação](validation.md)
