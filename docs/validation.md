# Testes e validação

**Estado: plano inicial; ainda sem resultados medidos.** Registar para cada ensaio a data, a versão do firmware e da central, o cenário, o resultado esperado e o observado. Indicar sempre quantos ensaios sustentam cada percentagem.

| Cenário | Resultado esperado | Estado |
| --- | --- | --- |
| SOS | Alerta apresentado na central. | Por testar |
| Movimento normal | Sem alerta de queda. | Por testar |
| Impacto sem imobilidade | Sem queda confirmada. | Por testar |
| Queda simulada com imobilidade | Alerta de queda após a janela de cancelamento. | Por testar |
| Suspeita cancelada | Evento de cancelamento; sem queda confirmada. | Por testar |
| Elétrodos ECG desligados | BPM marcado como inválido. | Por testar |
| GSR sem contacto | Leitura marcada como inválida ou ausente. | Por testar |
| Perda de comunicação | Dashboard indica último contacto e ausência de dados novos. | Por testar |
| Mensagem repetida | Sem duplicação do alerta. | Por testar |

## Resultados

Preencher durante os ensaios: contagens de acertos, falhas e falsos alarmes; mensagens enviadas e recebidas; tempo entre evento e apresentação do alerta; qualidade do ECG em movimento; comportamento do GSR; limitações observadas.

Não colocar neste repositório registos biométricos identificáveis de voluntários. Usar dados fictícios nos exemplos de software.
