# V2.1a — treino, port e validação

O treino final usa 198 gravações episódicas (85 antigas e 113 v2). As antigas são convertidas em memória de nominal para calibrado; as v2 não são convertidas. O único `daily_continuous` ficou fora do treino e da escolha de limiar e gerou zero alertas na verificação de sanidade. Os ficheiros episódicos anteriormente reservados como holdout integram este treino final. O diário e holdout já foram observados em experiências anteriores e não são testes independentes novos.

O gerador `treinar_exportar_v21a.py` grava modelo, hashes de todas as entradas, validação cruzada e limiar em `resultado_v21_producao/`; não altera automaticamente o header instalado. Foram treinadas 60 árvores, com 1 794 nós e limiar 0,5 selecionado por validação agrupada de gravações. SHA-256 do header instalado: `3cf98ff1751d03052b7f5d42162337e851b0b0d1099c3076cfd13c8d15897134`.

`paridade_v21.py` compara os headers candidatos com os instalados e avalia 7 627 janelas de 199 gravações. Erro absoluto máximo: features 0,0000123978; score 0,0000001103. Zero divergências de índice de pico, decisões por janela e confirmação de duas janelas. Isto não é igualdade bit a bit nem prova de paridade Xtensa para todas as entradas.

A suite `firmware/wearable/tests/run_host_tests.ps1` passou com modos 0, 1 e 2, trace, fronteiras da guarda, confirmação, resets, lacunas e rejeição de impacto ADC fora de gama. Compilação `arduino-cli compile --fqbn esp32:esp32:esp32`: 454 034 bytes de Flash e 40 772 bytes de RAM global. O ELF contém 21 528 bytes de nós mais 240 bytes de offsets: 21 768 bytes de dados do modelo, excluindo o código de inferência. A compilação usou `esp32:esp32` 3.3.12. O tempo de inferência tem de ser medido na placa através de `infer_us`/`max_us`; inclui preempções.

O modo por omissão é sombra 1, com trace ligado. Um port bem compilado e uma paridade nativa não demonstram eficácia ou segurança clínica: a V2.1a experimental falhou 5/18 quedas de P3 no LOPO e só deve ser avaliada na placa com ensaios físicos independentes antes de qualquer ensaio ativo.
