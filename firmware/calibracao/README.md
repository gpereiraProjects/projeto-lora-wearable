# Calibração ADXL335 e recolha a 100 Hz

Este sketch é independente do firmware operacional. Mede as seis orientações do ADXL335 e emite amostras para treino. Execute-o com o módulo **montado e fixado na orientação final do wearable**, com a mesma alimentação e os mesmos condensadores/filtro analógico: o sensor é ratiométrico e uma alteração de montagem ou tensão altera a relação entre os eixos físicos e as leituras. Registe essas condições; a calibração ADC em mV não calibra o sensor.

| Sinal | ESP32 | Canal |
|---|---:|---|
| X | GPIO4 | ADC2_CH0 |
| Y | GPIO34 | ADC1_CH6 |
| Z | GPIO39 | ADC1_CH3 |

O sketch não inicializa Wi-Fi: ADC2 é partilhado com Wi-Fi. Usa 12 bits, `ADC_11db` em cada pino e uma única `analogReadMilliVolts()` sequencial por eixo a cada período nominal de 10 ms. Usa a fórmula do wearable `(mV - zero_eixo) / sensibilidade_eixo`, na ordem física X/Y/Z, em g, com gravidade, sem rotação, filtragem, média por amostra ou clipping. A janela estatística de calibração é uma operação separada da captura. São reutilizadas as constantes de `../wearable/src/headers/config.h`; mantenha as duas pastas juntas.

## Compilar e carregar

**Arduino IDE:**

1. Instale o pacote **esp32 by Espressif Systems** através do Gestor de Placas, se ainda não estiver instalado. O projeto foi preparado com Arduino-ESP32 3.3.12.
2. Em **Ficheiro → Abrir**, abra `firmware/calibracao/calibracao.ino`. Mantenha `firmware/calibracao` e `firmware/wearable` na estrutura atual do projeto.
3. Em **Ferramentas → Placa**, selecione **ESP32 Dev Module**; em **Ferramentas → Porta**, selecione a porta da placa.
4. Clique em **Verificar** e depois em **Carregar**.
5. Abra **Ferramentas → Monitor Série**, escolha **115200 baud** e final de linha **Nova linha** ou CR/LF. Feche o Monitor Série antes de usar o programa Python: só uma aplicação pode utilizar a porta de cada vez.

O Arduino IDE serve para carregar o firmware e acompanhar a calibração. Para guardar os CSV automaticamente e treinar o modelo, instale também Python no computador.

**arduino-cli**, na raiz do repositório, com o core ESP32 já instalado:

```powershell
arduino-cli core list
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/calibracao
arduino-cli upload -p COM3 --fqbn esp32:esp32:esp32 firmware/calibracao
arduino-cli monitor -p COM3 -c baudrate=115200
```

Substitua `COM3` pela porta da placa. Se necessário, instale o core pela configuração de URLs e gestor de placas da Espressif. O comando de compilação usa a cache normal do Arduino; para controlar a localização, acrescente `--build-path <pasta-temporaria>`.

## Calibrar as seis posições

1. Abra a consola série e envie `status`; indica mV, g, magnitude e se os coeficientes ativos são nominais ou medidos. À partida são os valores atualmente definidos no `config.h` do wearable. `raw` mostra a mesma leitura instantânea.
2. Envie `cal`. Oriente a placa para que o eixo X **leia +1 g**; em caso de dúvida observe `raw` enquanto roda o módulo e escolha a orientação em que a tensão X aumenta. Mantenha-o imóvel e envie `x+`. Aguarde o fim dos 200 pontos (cerca de 2 s).
3. Rode 180° para X ler −1 g e envie `x-`. Repita com `y+`, `y-`, `z+`, `z-`, alinhando cada eixo com a gravidade. Não se baseie apenas no aspeto exterior da caixa: confirme o sentido elétrico dos eixos.
4. Cada janela imprime a média e o desvio padrão em mV para os três eixos. Um desvio superior a 10 mV, tensão fora de 100–3200 mV ou atraso de um período invalida a posição: estabilize a montagem e repita o respetivo comando. Este limite é um critério inicial, não uma certificação metrológica.
5. Após seis janelas válidas o sketch calcula `zero=(Vmais+Vmenos)/2` e `sens=(Vmais-Vmenos)/2` em cada eixo. Exige sensibilidade positiva entre 50 e 1000 mV/g, imprime a norma das seis orientações e ativa os novos coeficientes para a sessão. Se houver erro, verifique sentidos/montagem e recomece com `cal`.
6. Use `raw` em várias orientações de repouso: a magnitude deverá rondar 1,00 g; avisos fora de 0,9–1,1 g pedem revisão do alinhamento, alimentação e repetição. `show` imprime as definições C++ completas. Guarde-as e substitua as definições com os mesmos nomes em `firmware/wearable/src/headers/config.h`, incluindo `CALIBRACAO_ADXL335_MEDIDA = true`; não duplique as declarações. Recompile ambos os sketches após a edição.

A calibração realizada por comandos reside apenas em RAM e perde-se com reset, upload ou corte de alimentação. Os valores impressos devem ser guardados. Se o computador reiniciar a placa ao abrir a porta série, faça primeiro a ligação através do programa de recolha e **depois** calibre; não troque de aplicação entre calibrar e recolher. Depois de guardar os valores em `config.h` e recompilar, estes passam a ser o ponto de partida. Confirmar sempre com `status`.

## Recolher gravações

Instale Python, feche o Monitor Série do Arduino IDE e abra o PowerShell na raiz do projeto. Instale a biblioteca série e abra o gravador, substituindo `COM3` pela porta mostrada no Arduino IDE:

```powershell
python -m pip install pyserial
python firmware/calibracao/recolher.py --port COM3 --classe fall --pessoa p01 --destino data
```

A consola aceita os mesmos comandos; envie `status`, calibre se necessário, depois `start` e, terminado o ensaio, `stop`. Para sair, prima Ctrl+C. Um `start` emite metadados e o cabeçalho `ax,ay,az`, seguido de linhas de três valores decimais em g. `stop` imprime o resumo. O programa grava cada captura em `data/<classe>__<pessoa>__<YYYYMMDD_HHMMSS>.csv` e guarda o início com coeficientes e o resumo num `.log` homónimo. Use nomes de classe/pessoa com letras, números ou hífen. Comece gravações em segundos diferentes. Verifique a existência de ambos os ficheiros e do resumo antes de fechar. No Monitor Série também é possível copiar apenas o cabeçalho e as linhas num CSV, guardando os comentários à parte.

Para mudar de atividade ou pessoa, termine o programa com Ctrl+C e inicie-o novamente, por exemplo com `--classe walk --pessoa p01`. Abrir novamente a porta pode reiniciar a placa: confirme sempre a calibração com `status`. Cada gravação deve ter pelo menos 2 segundos (200 amostras), incluindo tempo antes e depois do movimento; o treinador ignora ficheiros mais curtos.

A contagem `amostras` corresponde às linhas aceites pela UART; `duracao_s` vai do início ao comando stop, `taxa_hz` é linhas/duração, `jitter_max_us` é o maior desvio absoluto entre intervalos de aquisição consecutivos e 10 000 µs, `slots_perdidos` conta períodos ultrapassados sem leitura, `linhas_descartadas` conta linhas sem espaço no buffer série e `invalidas` conta leituras fora de 100–3200 mV. A UART/USB e o computador podem ainda perder dados depois da aceitação pelo transmissor; confirme também o número de linhas do ficheiro contra `amostras`. Descarte ou investigue gravações com perdas, linhas descartadas, leituras inválidas, ausência do resumo ou taxa/jitter inadequados. O CSV mínimo não contém timestamps nem marca a localização das perdas: não permite reconstruí-las. Meça a cadência efetiva na placa antes de confiar em gravações; o alvo de 100 Hz não é uma garantia em todas as condições.

O loader existente reconhece **apenas `fall` como positivo**; por isso use `fall` para todas as direções e registe direção/cenário separadamente. Use, por exemplo, `walk`, `run`, `sit`, `bend`, `stairs-up`, `stairs-down`, `jump`, `tap` como negativos. Inclua quedas simuladas/controladas para a frente, trás e lados e negativos difíceis: marcha, corrida, sentar bruscamente, baixar-se, subir/descer escadas, saltos e toques no módulo. Faça quedas apenas em condições controladas com proteção e sem expor participantes a quedas perigosas.

Como ponto de partida prático, recolha pelo menos **10 pessoas**, em **2 sessões distintas por pessoa**, com pelo menos **5 gravações por direção de queda e por atividade negativa em cada sessão**; são mínimos de planeamento, não uma demonstração de desempenho. Varie velocidades, superfícies, posturas e atividades prolongadas representativas. Registe pessoa, sessão, dispositivo, montagem, alimentação, calibração, firmware, condições, cenário e anotações temporais de cada evento num manifesto separado. Reserve pessoas e sessões para teste final independente. Os logs e o CSV mínimo não substituem o manifesto nem as anotações `events.csv` descritos em `docs/audits/fall-model-2026-12-08/RELATORIO.md`.

## Treinar um primeiro modelo experimental

Os comandos seguintes são para PowerShell. Este treino permite experimentar o pipeline existente, mas **não valida o modelo para utilização real**. Reserve pessoas ou sessões completas para teste final independente e não inclua esses ficheiros no treino.

1. Na raiz do projeto, crie uma pasta de trabalho isolada e copie os scripts. É criada uma pasta temporária nova para não substituir o modelo existente:

   ```powershell
   $treino = Join-Path $env:TEMP ("guardian-treino-" + [guid]::NewGuid().ToString("N"))
   New-Item -ItemType Directory -Force "$treino\data" | Out-Null
   Copy-Item firmware/FallDetectionModel/FallDetectionModel/fall_detector.py $treino
   Copy-Item firmware/FallDetectionModel/FallDetectionModel/export_model.py $treino
   ```

2. Copie para `$treino\data` **apenas os CSV de treino**. Se todos os CSV de `data` forem de treino, use o comando seguinte; caso contrário, selecione os ficheiros individualmente e mantenha os reservados para teste noutra pasta:

   ```powershell
   Copy-Item data/*.csv "$treino\data"
   Get-ChildItem "$treino\data"
   ```

3. Crie um ambiente Python e instale as dependências. Registe as versões para poder reproduzir a experiência:

   ```powershell
   python -m venv "$treino\.venv"
   & "$treino\.venv\Scripts\python.exe" -m pip install numpy scipy scikit-learn joblib
   & "$treino\.venv\Scripts\python.exe" -m pip freeze | Out-File "$treino\versoes-python.txt"
   ```

4. Execute o treino a partir da pasta de trabalho; o script procura `data` relativamente à pasta atual:

   ```powershell
   Set-Location $treino
   & ".\.venv\Scripts\python.exe" .\fall_detector.py train
   ```

   O programa apresenta o número de janelas, as pessoas, o relatório de classificação e a matriz de confusão, e cria `fall_model.joblib` em `$treino`. Com pelo menos duas pessoas, usa validação *leave-one-person-out*. Com apenas uma pessoa, usa divisão por janelas, cujos resultados podem ser otimistas.

   Se faltarem exemplos de uma classe, confirme que existem ficheiros `fall__...csv` e de atividades sem queda, com pelo menos 200 amostras. O script atual também descarta janelas de queda com pico inferior a 2 g: pode ignorar quedas de menor impacto e enviesar a avaliação.

5. Exporte um header experimental de 60 árvores:

   ```powershell
   & ".\.venv\Scripts\python.exe" .\export_model.py `
       --model .\fall_model.joblib `
       --out .\fall_model_exportado.h `
       --max-trees 60
   ```

   O exportador apresenta uma comparação numérica do percurso das árvores exportadas com Python. O treino atual usa 300 árvores, enquanto a exportação acima usa apenas as primeiras 60, exigidas pelo motor atual do wearable. **As métricas das 300 árvores não validam o modelo exportado de 60**: avalie especificamente a versão exportada, incluindo o pré-filtro e o limiar, antes de a usar.

## Após a recolha

1. Controle qualidade, anote eventos reais independentemente do pico medido e mantenha juntas todas as janelas e variantes da mesma gravação. Divida por gravação/sessão **antes** de gerar janelas; avalie também por pessoa com `GroupKFold` e reserve pessoas/sessões finais fora da afinação. O treino antigo valida por pessoa quando existem pelo menos duas, mas não implementa todo este protocolo por gravação/sessão nem usa anotações dos eventos. Adapte o pipeline e o loader para respeitar a continuidade, calibração e anotações; não use os dados enriquecidos da auditoria com o `np.loadtxt` antigo sem adaptar as colunas.
2. Treine e avalie recall por evento, latência e falsos alarmes por hora em atividade representativa, incluindo impacto e negativos difíceis. Garanta as mesmas 19 features, 100 Hz, 200 amostras, gravidade e ausência de clipping do wearable, ou altere e valide explicitamente todo o contrato. Documente dataset, grupos, versões e parâmetros.
3. Exporte o modelo treinado com `firmware/FallDetectionModel/FallDetectionModel/export_model.py`, confira a compatibilidade das tabelas e substitua `firmware/wearable/src/headers/fall_ml/fall_model.h`. O motor atual exige 60 árvores e 19 features; alterações exigem adaptar e testar motor e testes. Atualize os vetores golden e compare Python/C++/placa; consulte `firmware/wearable/src/headers/fall_ml/README.md`.
4. Compile e teste o wearable em `GUARDIAN_FALL_ML_MODE=1` (sombra, valor por omissão), observando qualidade, pontuação, perdas e comportamento da heurística em ensaios representativos. Só depois de validação independente e testes de integração considere `GUARDIAN_FALL_ML_MODE=2`, com fallback e segurança do sistema verificados. O presente sketch não altera o firmware de produção.
