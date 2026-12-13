# Datasets locais — não versionados

Apenas este guia pertence ao Git. As quatro subpastas abaixo ficam no disco
local, excluídas por `.gitignore`; um clone novo não inclui as gravações.

| Subpasta local | Gravações de referência | Formato |
| --- | ---: | --- |
| `v1/` | 85 | CSV de três colunas + log de aquisição |
| `v2/` | 114 | CSV de nove colunas + JSON + log |
| `rejected/` | 19 | CSV + JSON + log, separados em `curtos_menos_200/` e `desvio_norma/` |
| `backup/` | 13 | CSV históricos preservados; não usados pelo treino atual |

Estas contagens descrevem a reorganização de dezembro de 2026; novas recolhas
podem aumentá-las. Nunca elimine uma gravação apenas por estar rejeitada ou
por existir uma versão posterior do modelo.

## Formatos e integridade

V1: `ax,ay,az`, em g, com gravidade. O pipeline converte em memória a calibração
nominal para a calibração medida; não altera os CSV. O log original é obrigatório
para validar calibração, contagens e perdas.

V2: `t_us,seq,valid,mv_x,mv_y,mv_z,ax,ay,az`. O JSON regista pessoa, classe,
notas, calibração, marcadores, perdas e avisos. CSV, JSON e log devem ter o mesmo
prefixo `<classe>__<pessoa>__<YYYYMMDD_HHMMSS>`. Não separar estes três ficheiros
nem misturar V1 com V2. Os loaders verificam integridade e hashes antes do treino.

Os conteúdos de `rejected/` não são lidos pelo treino atual; os resultados antigos
podem citá-los. `backup/` preserva entradas da auditoria histórica e não substitui
o conjunto V1 de 85 gravações.

## Recolher novos dados

Instale as [dependências](../requirements.txt), calibre e carregue o
[sketch de recolha](../calibracao/README.md), e execute na raiz:

```sh
python firmware/ml/calibracao/recolher.py --port COM3 --classe table_place --pessoa p01 --destino firmware/ml/datasets/v2
```

O destino indicado também é o default do gravador. Substitua a porta pela do
computador. Use pseudónimos e notas sem dados pessoais desnecessários. O treino
atual valida uma lista explícita de participantes e a calibração do ensaio;
novas pessoas, sessões ou formatos exigem uma atualização deliberada do protocolo.
Não sobrescreva as gravações de referência ao acrescentar novos ensaios.
