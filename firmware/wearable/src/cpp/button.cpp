#include "../headers/button.h"

#include "../headers/config.h"

namespace {

bool estavel = false;
bool ultimaLeituraBruta = false;
bool sosPendente = false;
uint8_t cliques = 0;

uint32_t alteracaoBrutaEm = 0;
uint32_t inicioPressao = 0;
uint32_t ultimoCliqueEm = 0;

}  // namespace

namespace botao {

/**
 * @brief Configura o botão normalmente aberto ligado entre GPIO e GND.
 * @param nenhum.
 * @return nenhum.
 * @details Ativa INPUT_PULLUP, lê o nível inicial (LOW significa premido), inicializa
 * o estado estável/bruto e os temporizadores de antirressalto/pressão, e limpa qualquer
 * SOS pendente.
 * @note Chamada uma vez por eventos::iniciar().
 */
void iniciar() {
  pinMode(configuracao::PINO_BOTAO, INPUT_PULLUP);
  estavel = digitalRead(configuracao::PINO_BOTAO) == LOW;
  ultimaLeituraBruta = estavel;
  alteracaoBrutaEm = millis();
  inicioPressao = estavel ? alteracaoBrutaEm : 0;
  sosPendente = false;
  cliques = 0;
  ultimoCliqueEm = 0;
}

/**
 * @brief Consulta o nível lógico estabilizado do botão.
 * @param nenhum.
 * @return true se o botão está premido; false se está solto.
 * @details Devolve a variável estavel, que só muda depois do intervalo de antirressalto
 * configurado em atualizar().
 * @note Usada pelo gestor de eventos para validar a duração de uma pressão longa.
 */
bool premido() {
  return estavel;
}

/**
 * @brief Atualiza o antirressalto e deteta a transição para premido.
 * @param agora Instante monotónico em milissegundos, normalmente obtido com millis().
 * @return nenhum.
 * @details Se a leitura elétrica mudar, regista o início da mudança. Só aceita uma
 * transição quando o nível se manteve durante ANTIRRESSALTO_BOTAO_MS; ao aceitar uma
 * nova pressão guarda o instante inicial e marca um SOS pendente.
 * @note Chamada periodicamente por eventos::atualizar().
 */
void atualizar(uint32_t agora) {
  bool leituraBruta = digitalRead(configuracao::PINO_BOTAO) == LOW;

  if (leituraBruta != ultimaLeituraBruta) {
    ultimaLeituraBruta = leituraBruta;
    alteracaoBrutaEm = agora;
  }

  if (leituraBruta != estavel && agora - alteracaoBrutaEm >= configuracao::ANTIRRESSALTO_BOTAO_MS) {
    estavel = leituraBruta;
    if (estavel) {
      inicioPressao = agora;
    } else {
      uint32_t duracao = agora - inicioPressao;
      if (duracao < configuracao::PRESSAO_CANCELAMENTO_MS) {
        if (!cliques || agora - ultimoCliqueEm > configuracao::JANELA_ENTRE_CLIQUES_SOS_MS) {
          cliques = 0;
        }
        ++cliques;
        ultimoCliqueEm = agora;
        if (cliques >= 3) {
          sosPendente = true;
          cliques = 0;
        }
      }
    }
  }

  if (cliques && agora - ultimoCliqueEm > configuracao::JANELA_ENTRE_CLIQUES_SOS_MS) {
    cliques = 0;
  }
}

/**
 * @brief Consome o pedido de SOS gerado por uma nova pressão.
 * @param nenhum.
 * @return true se havia um SOS pendente; false caso contrário.
 * @details Copia a flag sosPendente e limpa-a imediatamente, tornando o pedido de uso
 * único até outra transição de pressão ser reconhecida.
 * @note Chamada por eventos::atualizar() para iniciar SOS manual.
 */
bool consumirSos() {
  bool resultado = sosPendente;
  sosPendente = false;
  return resultado;
}

/**
 * @brief Verifica se a pressão atual começou dentro da janela de cancelamento.
 * @param inicio Instante monotónico em ms em que a suspeita foi criada.
 * @param limite Instante final exclusivo da janela de cancelamento, em ms.
 * @return true se o botão continua premido e a pressão começou em [inicio, limite);
 * false nos restantes casos.
 * @details Compara o instante guardado na transição de pressão com limites usando
 * diferenças com sinal, abordagem tolerante à volta do contador de millis().
 * @note Usada por eventos::atualizar() antes de aceitar uma pressão longa de cancelamento.
 */
bool cancelamentoIniciadoNaJanela(uint32_t inicio, uint32_t limite) {
  return estavel && (int32_t)(inicioPressao - inicio) >= 0 &&
         (int32_t)(inicioPressao - limite) < 0;
}

/**
 * @brief Verifica se a pressão contínua já atingiu a duração de cancelamento.
 * @param agora Instante monotónico atual em milissegundos.
 * @return true se permanece premido por pelo menos PRESSAO_CANCELAMENTO_MS; false
 * se foi solto antes, o tempo ainda não passou ou o botão não está inicializado.
 * @details Subtrai o instante inicial registado por atualizar() ao instante atual.
 * @note Usada em conjunto com cancelamentoIniciadoNaJanela() pelo gestor de eventos.
 */
bool cancelamentoConcluido(uint32_t agora) {
  return estavel && agora - inicioPressao >= configuracao::PRESSAO_CANCELAMENTO_MS;
}

}  // namespace botao
