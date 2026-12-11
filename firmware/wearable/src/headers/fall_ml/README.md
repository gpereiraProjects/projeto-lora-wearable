# Modelo de queda integrado no wearable

O `fall_model.h` integrado foi treinado em 9 de dezembro de 2026 com as 85 gravações de duas pessoas. O modelo foi treinado diretamente com 60 árvores; o SHA-256 do header exportado é `d41098e8c26765bdbe25e0c4e19f514820030c9755344e3b5e2742f2bf7773c9`. O cálculo das 19 features permanece em `fall_features.h`, com SHA-256 `d2624103ad83f2fd4eb0974ae40f4795d9c810c1f3f87c6fa8e81a5f617c23a3`.

O contrato é 100 Hz, 200 amostras X/Y/Z em g, incluindo gravidade, avaliação a cada 25 amostras, 19 features, 60 árvores, limiar 0,8 e pico mínimo de 2 g. Não se aplica clipping, rotação de eixos ou remoção de gravidade. Os CSV originais tinham calibração nominal e foram convertidos em memória para os coeficientes medidos agora em `config.h`; usar a mesma montagem, sensor e alimentação.

A avaliação por pessoa detetou pelo menos uma janela em 24/25 gravações de queda e teve um alerta em 60 gravações negativas. Não havia tempos de evento anotados, apenas duas pessoas e nenhum teste independente para o modelo final treinado com todos os dados. Estas métricas não demonstram eficácia ou latência em operação. A descrição, limitações, versões, dados por gravação e reprodução estão em [treino](../../../../calibracao/treino/README.md).

O modo por omissão é `GUARDIAN_FALL_ML_MODE=1` (sombra): o modelo é observado sem controlar os alarmes. No modo 2 (ativo experimental), o ML pode iniciar uma suspeita quando a janela e o resultado são válidos, com fallback para a heurística em caso de indisponibilidade, invalidez ou expiração. Uma decisão negativa válida não ativa o fallback. O modo 2 está disponível para ensaios, mas ainda não foi validado em operação.

O teste golden usa a gravação já incluída em `tests/fixtures/fall_ml_golden.csv` com uma transformação fixa de -0,5 g em X e valores de referência calculados independentemente em Python. O teste verifica as 19 features, a probabilidade e a integração em modos 0, 1 e 2. A paridade nativa do treino abrangeu 3526 janelas, mas não substitui testes em hardware com o firmware completo.

Só `fall_classifier_engine.cpp` inclui estes headers, dentro de um namespace. Um `static_assert` exige 60 árvores e 19 features; uma mudança de contrato exige atualizar explicitamente o motor e os testes. Não editar manualmente nós/thresholds. A fonte e os resultados experimentais não devem ser confundidos com as auditorias do modelo anterior.
