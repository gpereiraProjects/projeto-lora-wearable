# Modelo experimental V2.1a

O modelo de 60 árvores é gerado por `firmware/ml/v2/treinar_exportar_v21a.py`. As 85 gravações antigas são convertidas nominal→calibrado em memória; as gravações episódicas limpas v2 são usadas sem conversão. `daily_continuous` não entra no treino nem na escolha do limiar. Os dados episódicos, incluindo o antigo holdout, são agora usados no treino final: os testes físicos posteriores têm de ser independentes.

Contrato: 100 Hz, 200 amostras XYZ em g, passo 25, 18 features, pico >= 2 g no índice 55–140, score >= 0,5 e duas janelas positivas consecutivas. Uma lacuna, reset ou janela negativa reinicia a confirmação. O modo ativo aplica cooldown de 5 s; a configuração atual é `GUARDIAN_FALL_ML_MODE 2` e `GUARDIAN_FALL_ML_TRACE 0`. Leituras ADC fora de 100–3200 mV são rejeitadas antes da heurística e do ML.

O header de modelo contém 1 794 nós e SHA-256 `3cf98ff1751d03052b7f5d42162337e851b0b0d1099c3076cfd13c8d15897134`. Os metadados e hashes de entradas estão em `firmware/ml/v2/resultado_v21_producao/metadados.json`; os resultados da experiência anterior permanecem em `resultado_v21/`.

O teste de paridade `firmware/ml/v2/paridade_v21.py` compara headers instalados com os candidatos e percorre todas as janelas reais. Diferenças de arredondamento float entre NumPy e C++ não implicam igualdade bit a bit. O teste nativo e as métricas offline não substituem validação no ESP32, medições de latência nem ensaios físicos independentes.

Reprodução e dependências: [guia ML](../../../../ml/README.md) e [requirements.txt](../../../../ml/requirements.txt). Os dados ficam exclusivamente locais em `firmware/ml/datasets/`.
