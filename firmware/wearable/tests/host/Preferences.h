#pragma once
#include <cstring>
#include <map>
#include <string>
#include <vector>
namespace nvsTeste {
inline std::map<std::string, std::vector<uint8_t>> dados;
inline bool abre = true, grava = true;
}
class Preferences {
  std::string espaco;
public:
  bool begin(const char* nome, bool) { espaco = nome; return nvsTeste::abre; }
  void end() {}
  bool isKey(const char* chave) { return nvsTeste::dados.count(espaco + "/" + chave); }
  size_t getBytesLength(const char* chave) { return nvsTeste::dados[espaco + "/" + chave].size(); }
  size_t getBytes(const char* chave, void* destino, size_t tamanho) {
    const auto& dados = nvsTeste::dados[espaco + "/" + chave];
    if (dados.size() > tamanho) return 0;
    std::memcpy(destino, dados.data(), dados.size()); return dados.size();
  }
  size_t putBytes(const char* chave, const void* origem, size_t tamanho) {
    if (!nvsTeste::grava) return 0;
    const auto* inicio = (const uint8_t*)origem;
    nvsTeste::dados[espaco + "/" + chave] = {inicio, inicio + tamanho}; return tamanho;
  }
  uint32_t getUInt(const char* chave, uint32_t padrao) {
    uint32_t valor; return getBytesLength(chave) == sizeof(valor) &&
      getBytes(chave, &valor, sizeof(valor)) == sizeof(valor) ? valor : padrao;
  }
  uint8_t getUChar(const char* chave, uint8_t padrao) {
    uint8_t valor; return getBytesLength(chave) == 1 && getBytes(chave, &valor, 1) == 1 ? valor : padrao;
  }
  bool getBool(const char* chave, bool padrao) { return getUChar(chave, padrao); }
  size_t putUInt(const char* chave, uint32_t valor) { return putBytes(chave, &valor, sizeof(valor)); }
};
