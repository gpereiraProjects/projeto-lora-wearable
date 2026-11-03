# Ligações do wearable

**Estado: por confirmar na montagem.** Não escolher pinos ou tensões por aproximação; usar o esquema da versão exata da placa ESP32/LoRa e as fichas dos módulos disponíveis.

| Componente | Interface prevista | Pinos da placa | Alimentação | Verificação |
| --- | --- | --- | --- | --- |
| MPU6050 | I²C | A preencher | A confirmar | Leitura dos três eixos. |
| AD8232 | Saída analógica e sinais de elétrodos | A preencher | A confirmar | Sinal e deteção de elétrodos desligados. |
| GSR | Saída analógica | A preencher | A confirmar | Variação da leitura e contacto. |
| Botões | Entradas digitais | A preencher | A confirmar | SOS e cancelamento. |
| Buzzer e LED | Saídas digitais | A preencher | A confirmar | Aviso local. |
| Rádio LoRa | Integrado na placa | Confirmar no esquema | Integrado | Envio LoRaWAN. |

Acrescentar aqui o diagrama elétrico, a distribuição da alimentação e as alterações feitas durante a montagem. Não ligar uma pessoa aos elétrodos do ECG enquanto o circuito estiver ligado diretamente a equipamento de bancada ou a um PC sem isolamento adequado.
