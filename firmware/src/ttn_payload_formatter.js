// TTN > Payload formatters > Uplink > Custom Javascript. Formato FPort 3, v1.
function decodeUplink(input) {
  var b=input.bytes;
  if (input.fPort!==3 || !b || b.length!==24 || b[0]!==1)
    return {errors:["Esperados 24 bytes, versao 1, na porta 3"]};
  if (b[1]<1 || b[1]>4 || b[2]>3 || (b[3]&0xF8))
    return {errors:["Tipo, causa ou flags invalidos"]};
  function u32(i) { return (b[i]*0x1000000 + (b[i+1]<<16) + (b[i+2]<<8) + b[i+3])>>>0; }
  function i32(i) { return (b[i]<<24)|(b[i+1]<<16)|(b[i+2]<<8)|b[i+3]; }
  var gps=(b[3]&1)!==0, bpm=(b[3]&2)!==0, utc=(b[3]&4)!==0;
  var eventNames=[null,"manual_sos","automatic_alarm","cancelled","heartbeat"];
  var id=u32(4);
  var epoch=u32(8);
  return {data:{
    payload_version:1,
    event_type:eventNames[b[1]],
    event_id:id===0?null:id,
    fall_detected:(b[2]&1)!==0,
    cardiac_change_detected:(b[2]&2)!==0,
    manual_sos:b[1]===1,
    gps_valid:gps,
    latitude:gps?i32(12)/1000000:null,
    longitude:gps?i32(16)/1000000:null,
    gps_age_s:gps?b[22]:null,
    bpm_valid:bpm,
    bpm_mean:bpm?b[20]:null,
    bpm_reference:bpm?b[21]:null,
    event_time_utc:utc&&epoch?new Date(epoch*1000).toISOString():null,
    cancel_elapsed_s:b[1]===3?b[23]:null
  }};
}
if (typeof module!=="undefined") module.exports={decodeUplink};
