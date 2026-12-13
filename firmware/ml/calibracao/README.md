# Calibração ADXL335 e recolha a 100 Hz

Este sketch é independente do firmware operacional. Mede as seis orientações do ADXL335 e emite amostras para treino. Execute-o com o módulo **montado e fixado na orientação final do wearable**, com a mesma alimentação e os mesmos condensadores/filtro analógico: o sensor é ratiométrico e uma alteração de montagem ou tensão altera a relação entre os eixos físicos e as leituras. Registe essas condições; a calibração ADC em mV não calibra o sensor.

| Sinal | ESP32 | Canal |
|---|---:|---|
| X | GPIO4 | ADC2_CH0 |
| Y | GPIO34 | ADC1_CH6 |
| Z | GPIO39 | ADC1_CH3 |

O sketch não inicializa Wi-Fi: ADC2 é partilhado com Wi-Fi. Usa 12 bits, `ADC_11db` em cada pino e uma única `analogReadMilliVolts()` sequencial por eixo a cada período nominal de 10 ms. Usa a fórmula do wearable `(mV - zero_eixo) / sensibilidade_eixo`, na ordem física X/Y/Z, em g, com gravidade, sem rotação, filtragem, média por amostra ou clipping. A janela estatística de calibração é uma operação separada da captura. São reutilizadas as constantes de `../../wearable/src/headers/config.h`; mantenha as duas pastas juntas.

## Compilar e carregar

**Arduino IDE:**

1. Instale o pacote **esp32 by Espressif Systems** através do Gestor de Placas, se ainda não estiver instalado. O projeto foi preparado com Arduino-ESP32 3.3.12.
2. Em **Ficheiro → Abrir**, abra `firmware/ml/calibracao/calibracao.ino`. Mantenha `firmware/ml/calibracao` e `firmware/wearable` na estrutura atual do projeto.
3. Em **Ferramentas → Placa**, selecione **ESP32 Dev Module**; em **Ferramentas → Porta**, selecione a porta da placa.
4. Clique em **Verificar** e depois em **Carregar**.
5. Abra **Ferramentas → Monitor Série**, escolha **115200 baud** e final de linha **Nova linha** ou CR/LF. Feche o Monitor Série antes de usar o programa Python: só uma aplicação pode utilizar a porta de cada vez.

O Arduino IDE serve para carregar o firmware e acompanhar a calibração. Para guardar os CSV automaticamente e treinar o modelo, instale também Python no computador.

**arduino-cli**, na raiz do repositório, com o core ESP32 já instalado:

```powershell
arduino-cli core list
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/ml/calibracao
arduino-cli upload -p COM3 --fqbn esp32:esp32:esp32 firmware/ml/calibracao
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
python -m pip install -r firmware/ml/requirements.txt
python firmware/ml/calibracao/recolher.py --port COM3 --classe fall --pessoa p01 --destino firmware/ml/datasets/v2
```

A consola aceita `status`, `cal`, `start` e `stop`. Use `--notas "texto"` para guardar condições como montagem, superfície e cenário. Para cada captura o programa cria `.csv`, `.log` e `.json` com o nome `<classe>__<pessoa>__<YYYYMMDD_HHMMSS>`; comece gravações em segundos diferentes. O JSON é um manifesto por gravação e contém pessoa, classe, notas, calibração ativa, marcadores, perdas e avisos. Use letras, números ou hífen no identificador da pessoa.

Exemplo de negativo para pousar na mesa:

```powershell
python firmware/ml/calibracao/recolher.py --port COM3 --classe table_place --pessoa p01 --notas "mesa rigida, cinto" --destino firmware/ml/datasets/v2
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

**Compatibilidade:** as 85 gravações V1 de três colunas permanecem em `firmware/ml/datasets/v1`. As novas gravações V2 têm nove colunas, manifest JSON e log; o loader de `firmware/ml/v2/experimentar.py` valida este formato. Não misture os dois formatos na mesma pasta.

## Treino e paridade atuais

Instale as dependências de [requirements.txt](../requirements.txt) como descrito no [guia ML](../README.md). O destino por omissão do gravador é `firmware/ml/datasets/v2`, resolvido a partir do script mesmo que o diretório de trabalho mude.

```sh
python firmware/ml/v2/experimentar.py
python firmware/ml/v2/experimentar_v21.py
python firmware/ml/v2/treinar_exportar_v21a.py
python firmware/ml/v2/paridade_v21.py
```

Estes comandos geram resultados locais e podem substituir os resultados anteriores da respetiva experiência; não os execute para apenas consultar o repositório. O exportador não instala automaticamente headers no wearable. O V1 é [histórico](../v1_legacy/README.md).

O contrato instalado V2.1a usa 18 features, 60 árvores, 100 Hz, 200 amostras, passo 25, pico >=2 g no índice 55–140, score >=0,5 e duas janelas positivas consecutivas. A configuração atual é `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`. Confirme a calibração e preserve os testes golden antes de qualquer futura alteração do modelo. Ver [proveniência do modelo](../../wearable/src/headers/fall_ml/README.md).

## Estado da calibração instalada

O wearable já usa a calibração medida de seis orientações (`CALIBRACAO_ADXL335_MEDIDA=true`), com zeros e sensibilidades por eixo em `config.h`; a recolha não está à espera de uma calibração inicial. A sequência acima serve para reproduzir ou recalibrar uma montagem diferente. O grupo reportou ensaios físicos V2.1a em sombra e ativo, incluindo repouso com score aproximadamente 0,12–0,15, rejeição de pousagens/sentar/saltos, deteção de queda, inferência aproximadamente 0,6 ms e `acc_gaps=0` nos excertos. [Evidências e limites](../../../docs/validation.md#validação-física-do-v21a-na-placa).
