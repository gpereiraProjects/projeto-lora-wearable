# Calibração e pipeline ML

O wearable usa o modelo experimental **V2.1a**, com 18 features, 60 árvores,
100 Hz, 200 amostras e passo 25. Uma janela exige pico >=2 g no índice 55–140
e score >=0,5; são necessárias duas janelas positivas consecutivas. A configuração
atual mantém `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`.
O modo ativo experimental foi ensaiado na placa, assim como o modo sombra. A generalização para novas pessoas/sessões exige avaliação independente.

| Pasta | Conteúdo |
| --- | --- |
| [calibracao](calibracao/README.md) | Sketch ADXL335 e recolha série CSV/JSON/log |
| [v2](v2/README.md) | Benchmarks V2/V2.1, exportação e paridade V2.1a |
| [v1_legacy](v1_legacy/README.md) | Features/exportador históricos e baseline V1 |
| [datasets](datasets/README.md) | Guia versionado; dados exclusivamente locais |

Os headers instalados estão no [wearable](../wearable/src/headers/fall_ml/README.md).
O exportador grava candidatos em `v2/resultado_v21_producao/` e não os instala
automaticamente. A paridade compara os hashes dos headers candidatos e instalados.

## Ambiente reproduzível

Na raiz do repositório, com Python 3.12:

```sh
python -m venv .venv
```

Ative com `.venv\Scripts\Activate.ps1` no PowerShell ou
`source .venv/bin/activate` em Linux/macOS. Depois:

```sh
python -m pip install -r firmware/ml/requirements.txt
python -B -m unittest discover -s firmware/ml/calibracao -p "test_*.py" -v
python -B -m unittest discover -s firmware/ml/v2 -p "test_*.py" -v
python -B firmware/ml/v2/paridade_v21.py
```

As versões de [requirements.txt](requirements.txt) foram lidas dos ambientes
Python usados localmente no treino/paridade e na recolha. O teste de paridade
exige os datasets privados completos e um compilador C++17: procura `g++` no
PATH, com fallback MSYS2 no Windows. Para outra instalação, acrescente
`--compiler <caminho-do-compilador>`.

## Recolha e reprodução do treino

Consultar [calibração](calibracao/README.md) e [datasets](datasets/README.md).
O gravador escreve por omissão em `firmware/ml/datasets/v2`, independentemente
do diretório de trabalho. Na raiz:

```sh
python firmware/ml/calibracao/recolher.py --port COM3 --classe fall --pessoa p01
python firmware/ml/v2/experimentar.py
python firmware/ml/v2/experimentar_v21.py
python firmware/ml/v2/treinar_exportar_v21a.py
python firmware/ml/v2/paridade_v21.py
```

Substitua `COM3` pela porta local, como `/dev/ttyUSB0`. Os treinos podem substituir
os outputs da respetiva experiência; preserve resultados que pretenda comparar.
`resultado/`, `resultado_limpo/` e `resultado_v21/` documentam fases anteriores.
O baseline em `v1_legacy/resultado/fall_model.joblib` continua necessário ao
benchmark; não o substitua ao consultar ou testar o projeto.

O treino final V2.1a inclui os antigos dados de holdout episódico, mas exclui
`daily_continuous`. A paridade numérica e os testes nativos complementam os ensaios na placa descritos abaixo; não medem a latência ponta a ponta nem substituem avaliação com novas pessoas/sessões independentes.

## Dados privados e publicação

Um clone público contém apenas o README dos datasets. CSV, manifests e logs
ficam locais e devem ser mantidos juntos. Não publique identificadores,
notas pessoais ou dados biométricos sem uma revisão específica. Os resultados
históricos podem mencionar identificadores dos ensaios; não equivalem a um
dataset público anonimizado.

Retirar dados do índice não os remove dos commits anteriores. Esta reorganização não reescreve o histórico Git; rever esse histórico separadamente antes de publicar material que deva permanecer privado.

## Ensaios físicos V2.1a

O grupo reportou validação física na placa em modo sombra e modo ativo: repouso estável na mesa com score aproximadamente 0,12–0,15, rejeição de pousagens na mesa, sentar e saltos, e deteção de queda em tempo real. A inferência observada foi aproximadamente 0,6 ms, com `acc_gaps=0` nos excertos reportados. Estes resultados descrevem os cenários funcionais/físicos validados pelo grupo, sem extrapolar uma taxa geral de acerto, cobertura de novos utilizadores ou validação clínica.

A guarda exige pico >=2 g: uma queda muito amortecida pode não gerar deteção ML. O tempo de aproximadamente 0,6 ms refere-se à inferência observada, não à janela de aquisição, às duas confirmações ou à entrega LoRaWAN. [Validação consolidada](../../docs/validation.md#validação-física-do-v21a-na-placa).


## Identificadores de participantes

Os resultados publicos usam P1, P2 e P3. Novas recolhas devem usar esses codigos.
Para manter os nomes dos ficheiros locais antigos, o carregador V2 aceita
um mapa privado em datasets/participant_aliases.local.json, com aliases locais
como chaves e P1/P2/P3 como valores. Esse ficheiro e ignorado pelo Git; nao deve
ser publicado. A normalizacao dos relatorios nao altera os CSV nem os manifests
originais.
