#pragma once
#include <cstddef>
#include <cstdint>
using RadioLibTime_t = uint32_t;
constexpr int RADIOLIB_ERR_NONE = 0, RADIOLIB_ERR_RX_TIMEOUT = -6;
constexpr int RADIOLIB_ERR_UPLINK_UNAVAILABLE = -100, RADIOLIB_ERR_NETWORK_NOT_JOINED = -101;
constexpr int RADIOLIB_LORAWAN_UPLINK = 0;
constexpr int RADIOLIB_RADIO_MODE_TX = 1;
constexpr int RADIOLIB_SX127X_SLEEP = 0;
constexpr int RADIOLIB_SX127X_REG_OP_MODE = 1, RADIOLIB_SX127X_TX = 3;
constexpr int RADIOLIB_SX127X_RXCONTINUOUS = 5, RADIOLIB_SX127X_RXSINGLE = 6;
using RadioModeType_t = int;
struct RadioModeConfig_t { struct { size_t len; const uint8_t* data = nullptr; } transmit; };
struct DataRateTeste { int modem = 0, dr = 0, pc = 0; };
inline uint32_t tempoAirtimeTeste = 0, toaTeste = 50;
inline int modoRadioTeste = 0;
inline unsigned leiturasModoRadioTeste = 0;
inline unsigned joinsTeste = 0;
inline bool sessaoTeste = false;
constexpr int RADIOLIB_LORAWAN_NEW_SESSION = 2;
constexpr size_t RADIOLIB_LORAWAN_PERSISTENCE_BUF_SIZE = 64;
constexpr size_t RADIOLIB_LORAWAN_MAX_PAYLOAD_SIZE = 242;
constexpr int RADIOLIB_LORAWAN_CLASS_A = 0, RADIOLIB_LORAWAN_CLASS_C = 2;
#define RADIOLIB_UNIT_MEGA(valor) (valor)
struct LoRaWANBand_t { DataRateTeste dataRates[1]; };
inline LoRaWANBand_t EU868;
struct ConfigLoRa_t { int frequency; };
struct Module {
  Module(int, int, int, int) {}
  int16_t SPIgetRegValue(uint32_t, uint8_t = 7, uint8_t = 0) {
    ++leiturasModoRadioTeste;
    return modoRadioTeste;
  }
};
struct SX1276 {
  Module* modulo;
  SX1276(Module* m): modulo(m) {}
  int begin(ConfigLoRa_t) { return 0; }
  virtual int16_t stageMode(RadioModeType_t, RadioModeConfig_t*) { return 0; }
  virtual int16_t launchMode() { return 0; }
  uint32_t calculateTimeOnAir(int, int, int, size_t) { return toaTeste * 1000; }
protected:
  // Mesmo acesso que SX127x na RadioLib 8.0.0 instalada.
  Module* getMod() { return modulo; }
};
struct LoRaWANEvent_t { uint8_t fPort = 0; bool confirming = false; };
struct LoRaWANJoinEvent_t { uint16_t devNonce = 1; };
inline int16_t (*transmitirTeste)(const uint8_t*, bool, uint8_t*, size_t*, LoRaWANEvent_t*) = nullptr;
struct LoRaWANNode {
protected:
  SX1276* phyLayer;
  const LoRaWANBand_t* band;
  struct { uint8_t dr = 0; } channels[1];
public:
  bool duty = false;
  uint32_t budget = 0;
  void (*espera)(RadioLibTime_t) = nullptr;
  LoRaWANNode(SX1276* p, const LoRaWANBand_t* b, int): phyLayer(p), band(b) {}
  void setSleepFunction(void (*cb)(RadioLibTime_t)) { espera = cb; }
  void setDutyCycle(bool ativa, uint32_t limite) { duty = ativa; budget = limite; }
  uint32_t timeUntilUplink() { return relogioTeste < tempoAirtimeTeste ? tempoAirtimeTeste - relogioTeste : 0; }
  bool isActivated() { return sessaoTeste; }
  uint32_t getLastToA() { return 0; }
  int beginOTAA(uint64_t, uint64_t, const uint8_t*, const uint8_t*) { return 0; }
  void setCallbackStorePersistence(void (*)(uint8_t*, size_t)) {}
  void setCallbackStoreSession(void (*)(uint8_t*, size_t)) {}
  void setCallbackRestorePersistence(void (*)(uint8_t*, size_t)) {}
  int loadBuffers() { return 0; }
  int activateOTAA(LoRaWANJoinEvent_t*) { ++joinsTeste; sessaoTeste = true; return RADIOLIB_LORAWAN_NEW_SESSION; }
  uint32_t getDevAddr() { return 42; }
  int setClass(int) { return 0; }
  int getDownlinkClassC(uint8_t*, size_t*, LoRaWANEvent_t*) { return 0; }
  int sendReceive(const uint8_t* dados, size_t tamanho, uint8_t porta, uint8_t* rececao,
                  size_t* comprimento, bool confirmado, LoRaWANEvent_t*, LoRaWANEvent_t* evento) {
    assert(tamanho == 24 && porta == 3);
    return transmitirTeste(dados, confirmado, rececao, comprimento, evento);
  }
};
