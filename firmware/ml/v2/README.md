# Pipeline V2 e modelo experimental V2.1a

Esta pasta reúne benchmarks Python V2/V2.1, exportação V2.1a e paridade C++. Os scripts não instalam automaticamente headers nem alteram o firmware. O wearable já contém o candidato V2.1a, com 18 features, confirmação de duas janelas, `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`. Consultar [RELATORIO_LIMPO.md](RELATORIO_LIMPO.md) e `resultado_limpo/resultados.json` para os resultados dos dados limpos. [RELATORIO.md](RELATORIO.md) e `resultado/` preservam a experiência anterior. Os artefactos incluem nomes de participantes e modelos experimentais; não são modelos aprovados para implantação.

Ative o ambiente Python 3.12 do [guia principal](../README.md), instale [requirements.txt](../requirements.txt) e execute na raiz:

```powershell
python -m pip install -r firmware/ml/requirements.txt
python -B -m unittest discover -s firmware/ml/v2 -p 'test_*.py' -v
python -B firmware/ml/v2/experimentar.py
```

A experiência lê as 85 gravações antigas em `firmware/ml/datasets/v1` e os ficheiros em `firmware/ml/datasets/v2`, mais o modelo anterior em `firmware/ml/v1_legacy/resultado/fall_model.joblib`. O código recusa classes e participantes desconhecidos, gravações com falhas de integridade e CSV duplicados por hash. O JSON lista as gravações curtas excluídas. Os resultados e modelos experimentais são gravados em `firmware/ml/v2/resultado_limpo`, substituído ao executar novamente o programa. O relatório limpo é uma fotografia desta execução e não é atualizado automaticamente.

O bloco `daily_continuous` é reservado para avaliação e excluído de todo o treino e da escolha de limiares. A execução exige exatamente um bloco contínuo com repouso observável e rejeita duas ou mais janelas estacionárias consecutivas de 0,5 s com norma fora de 0,88–1,12 g. Esta regra é uma verificação operacional, não uma certificação elétrica. O holdout é separado por ficheiro e classe de P3; o LOPO de P3 inclui os ficheiros do holdout, mas não os usa no treino. O modelo baseline já viu gravações de P1 e P2, pelo que a sua avaliação nessas pessoas não é LOPO independente.

Os intervalos das features físicas são inclusivos. Ao comparar médias vetoriais quase nulas (<1e-6 g), o cosseno definido é 0; esta convenção pertence ao benchmark físico V2, que não é o modelo instalado. A guarda 25≤pico≤145 e o pico mínimo de 2 g são exigidos na seleção de treino V2 e na decisão. A variante física V2 deste benchmark usa float32 e testes de rotação; não foi portada para o wearable. A variante posterior V2.1a de 18 features tem port C++ e paridade nativa, descritos abaixo; o V2.1a também tem os ensaios na placa reportados no final desta página.

## Experiência V2.1

Depois de executar a experiência limpa, correr no mesmo ambiente:

```powershell
python -B firmware/ml/v2/experimentar_v21.py
```

Os resultados ficam em `resultado_v21/resultados.json`, sem substituir os resultados ou modelos anteriores. O programa confirma os hashes dos dados e reutiliza os mesmos ficheiros de treino e holdout. Avalia as janelas de 200 e 300 amostras e seleciona a janela da V2.1c por validação cruzada interna, repetindo essa seleção dentro de cada treino LOPO. Não usa o contínuo ou o holdout para selecionar a janela nem o limiar. A regra de duas janelas não é avaliável num ficheiro com menos de duas janelas completas; esses ficheiros não entram nos denominadores das métricas e são listados em `window_coverage`. A comparação das janelas tem, por isso, cobertura diferente.

## Treino final V2.1a e paridade

```powershell
python -B firmware/ml/v2/treinar_exportar_v21a.py
python -B firmware/ml/v2/paridade_v21.py
```

O primeiro comando treina com todos os ficheiros episódicos disponíveis e grava o candidato e metadados em `resultado_v21_producao/`; não instala automaticamente o header no wearable. O compilador é detetado com `shutil.which("g++")`, com fallback MSYS2 no Windows; pode indicar `--compiler <caminho>`. O segundo comando confirma que os headers de modelo e features instalados são iguais aos candidatos antes de comparar todas as janelas em Python e C++. Caso os dados ou headers mudem, instale e valide explicitamente a nova versão. São toleradas pequenas diferenças de arredondamento até 1e-4 nas features e 1e-5 no score, exigindo zero divergências nas decisões e índices de pico. O antigo holdout passou a integrar o treino final; os ensaios físicos já reportados são observações funcionais; a avaliação de generalização exige novas pessoas/sessões independentes.

## Ensaios na placa e configuração instalada

Random Forest V2.1a: 60 árvores, 18 features, janela de 200 amostras a 100 Hz, passo 25, pico >=2 g com `55 <= peak_idx <= 140`, limiar `0,50` e confirmação de duas janelas positivas consecutivas. A configuração atual é `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`; um resultado ML indisponível, inválido ou expirado usa a heurística em fallback.

O grupo reportou validação física na placa em modo sombra e modo ativo: repouso estável na mesa com score aproximadamente 0,12–0,15, rejeição de pousagens na mesa, sentar e saltos, e deteção de queda em tempo real. A inferência observada foi aproximadamente 0,6 ms, com `acc_gaps=0` nos excertos reportados. Estes resultados descrevem os cenários funcionais/físicos validados pelo grupo, sem extrapolar uma taxa geral de acerto, cobertura de novos utilizadores ou validação clínica. A inferência não equivale à latência total do alerta. Quedas muito amortecidas podem ficar abaixo da guarda de 2 g. [Evidência consolidada](../../../docs/validation.md#validação-física-do-v21a-na-placa).
