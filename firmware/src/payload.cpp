#include "payload.h"
namespace {
void u32(uint8_t* p,uint32_t v) { p[0]=v>>24; p[1]=v>>16; p[2]=v>>8; p[3]=v; }
}
namespace payload {
void encode(const Event& e,uint8_t out[LENGTH]) {
  for (size_t i=0;i<LENGTH;++i) out[i]=0;
  out[0]=1; out[1]=(uint8_t)e.type; out[2]=(uint8_t)e.cause;
  out[3]=(e.gps.fix?1:0)|(e.bpmValid?2:0)|(e.gps.timeValid?4:0);
  u32(out+4,e.id);
  u32(out+8,e.gps.timeValid?e.epoch:0);
  u32(out+12,e.gps.fix?(uint32_t)e.gps.latE6:0);
  u32(out+16,e.gps.fix?(uint32_t)e.gps.lonE6:0);
  out[20]=e.bpmValid?e.bpm:0;
  out[21]=e.bpmValid?e.referenceBpm:0;
  uint32_t age=e.gps.fix?e.occurredMs-e.gps.lastFixMs:255;
  out[22]=age<255000UL?age/1000UL:255;
  out[23]=e.cancelElapsedSeconds;
}
}
