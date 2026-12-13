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

A consola aceita `status`, `cal`, `start` e `stop`. Use `--notas "texto"` para guardar condições como montagem, superfície e cenário. Para cada captura o programa cria `.csv`, `.log` e `.json` com o nome `<classe>__<pessoa>__<YYYYMMDD_HHMMSS>`; comece gravações em segundos diferentes. O JSON é um manifesto por gravação e contém pessoa, classe, notas, calibração ativa, marcadores, perdas e avisos. Use letras, números ou hífen no identificador da pessoa.

Exemplo de negativo para pousar na mesa:

```powershell
python firmware/calibracao/recolher.py --port COM3 --classe table_place --pessoa p01 --notas "mesa rigida, cinto" --destino data
```

Envie `start`. Durante a gravação, prima **Enter** numa linha vazia ou escreva `mark` e Enter para pedir um marcador. O ESP32 responde com `# EVENT` e o marcador confirmado é guardado no JSON com `t_us` e `seq_ref`. O instante é lido no ESP32 quando recebe o comando: inclui atrasos humanos, do terminal, USB e série, pelo que não é um timestamp exato do impacto. `seq_ref` é a última sequência adquirida antes do processamento do comando, podendo corresponder a uma linha que não chegou ao CSV; não é interpolação. Marcadores sem confirmação ficam no JSON com `confirmado=false`. Num firmware antigo não é possível marcar com este protocolo.

Envie `stop` e aguarde o resumo e a gravação do JSON antes de iniciar outro ensaio ou sair com Ctrl+C. Se ocorrer interrupção, o programa tenta fechar a gravação e assinalá-la como incompleta; uma falha abrupta do computador pode impedir a criação do manifesto. Ao voltar a abrir a porta, a placa pode reiniciar: confirme a calibração com `status`.

O formato novo é:

```csv
t_us,seq,valid,mv_x,mv_y,mv_z,ax,ay,az
```

`t_us` é o tempo monotónico em microssegundos desde o arranque da placa, imediatamente antes das leituras sequenciais X/Y/Z; reinicia com a placa. `seq` começa em 0 por captura e avança também pelos períodos perdidos e linhas descartadas. `valid=1` exige os três eixos entre 100 e 3200 mV; `valid=0` conserva as leituras e não deve ser usado como janela válida de treino. As colunas `ax,ay,az` estão em g, com 4 casas decimais e gravidade. A primeira linha pode ter `seq>0` se houver slots iniciais perdidos. A aquisição continua a ter uma leitura por eixo a cada 10 ms nominais, sem Wi-Fi; verifique na placa a cadência efetiva.

O manifesto regista as contagens do firmware e, separadamente, lacunas de sequência no CSV, linhas duplicadas, sequência fora de ordem, tempo não crescente, valores inválidos e linhas malformadas. `lacunas_seq_finais` usa `slots_totais` para evidenciar perdas depois da última linha recebida. Não some estas contagens cegamente: podem descrever o mesmo slot perdido em pontos diferentes do percurso. `invalidas` do firmware conta leituras inválidas efetuadas, incluindo eventuais linhas não enviadas; `valid_0_no_csv` conta apenas as recebidas. Ausência de resumo, erros, diferenças no número de linhas ou marcadores sem confirmação geram avisos. Inspecione e repita ou exclua gravações comprometidas.

Classes permitidas: `fall`, `table_rest`, `table_place`, `lie_down`, `wear_handle`, `sit_hard`, `daily_continuous`, `walk`, `run`, `jump`, `sit`, `bend`, `stairs-up`, `stairs-down` e `tap`. Para mudar de classe ou pessoa, feche com Ctrl+C e execute novamente o programa. Use `fall` para as quedas e registe direção e cenário nas notas. Recolha negativos representativos e de longa duração; ensaios de queda devem ser controlados e protegidos.

**Compatibilidade:** as 85 gravações antigas `ax,ay,az` não são alteradas e continuam legíveis pelo treino atual; o novo parser também reconhece esse cabeçalho antigo, mas não consegue recuperar timestamps, sequência nem marcadores que não foram gravados. O CSV novo de nove colunas **não é compatível com `treinar.py` nem com o loader antigo ainda**. Guarde os novos dados numa pasta própria e não os misture com as 85 gravações usadas pelo treino; a adaptação do pipeline será feita no Passo 2C. Os passos de treino abaixo aplicam-se apenas ao formato antigo e são experimentais.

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
