#include "buzzer.h"
#include "config.h"
namespace {
enum class Mode { Off, Warning, Morse, Periodic } mode=Mode::Off;
uint32_t started=0, stepAt=0;
uint8_t step=0;
// SOS como um unico sinal: ...---...; ponto=150 ms, traco=450 ms.
constexpr uint16_t lengths[]={cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS,
  cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS,
  cfg::MORSE_DOT_MS*3,cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS*3,
  cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS*3,cfg::MORSE_DOT_MS,
  cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS,
  cfg::MORSE_DOT_MS,cfg::MORSE_DOT_MS};
void out(bool on) { digitalWrite(cfg::BUZZER, on?HIGH:LOW); }
}
namespace buzzer {
void begin() { pinMode(cfg::BUZZER,OUTPUT); out(false); }
void warning(uint32_t now) { mode=Mode::Warning; started=now; out(true); }
void alarm(uint32_t now) { mode=Mode::Morse; started=stepAt=now; step=0; out(true); }
void stop() { mode=Mode::Off; out(false); }
void update(uint32_t now) {
  if (mode==Mode::Off) return;
  if (mode==Mode::Warning) {
    out((now-started)%(cfg::BUZZER_WARN_ON_MS+cfg::BUZZER_WARN_OFF_MS)<cfg::BUZZER_WARN_ON_MS);
    return;
  }
  if (now-started>=cfg::BUZZER_LIMIT_MS) { stop(); return; }
  if (mode==Mode::Morse) {
    if (now-stepAt>=lengths[step]) {
      stepAt+=lengths[step]; ++step;
      if (step>=sizeof(lengths)/sizeof(lengths[0])) {
        mode=Mode::Periodic; stepAt=now; out(false);
      } else out((step%2)==0);
    }
    return;
  }
  out((now-stepAt)%(cfg::BUZZER_ALARM_OFF_MS+cfg::BUZZER_ALARM_ON_MS)>=cfg::BUZZER_ALARM_OFF_MS);
}
}
