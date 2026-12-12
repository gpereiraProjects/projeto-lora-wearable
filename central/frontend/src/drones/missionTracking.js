export const terminalPhases=new Set(['completed','failed','connection_lost','manual_intervention']);
export function distanceMeters(a,b){
  if(!a||!b||![a.latitude,a.longitude,b.latitude,b.longitude].every(Number.isFinite))return null;
  const rad=Math.PI/180,dLat=(b.latitude-a.latitude)*rad,dLon=(b.longitude-a.longitude)*rad;
  const h=Math.sin(dLat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dLon/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
export function missionTracking(execution,telemetry,now=Date.now()){
  const fresh=value=>value&&Number.isFinite(value.receivedAt)&&now-value.receivedAt<=5000&&value.receivedAt<=now+1000;
  const positionFresh=!!(telemetry?.connected&&telemetry.positionFresh&&telemetry.gpsFresh&&fresh(telemetry.heartbeat)&&fresh(telemetry.position)&&fresh(telemetry.gps)&&telemetry.gps.fixType>=3);
  const returning=['returning','landing'].includes(execution?.phase);
  return {positionFresh,position:telemetry?.position,returning,
    distance:positionFresh?distanceMeters(telemetry.position,returning?execution?.home:execution?.destination):null,
    altitude:positionFresh?telemetry.position.relativeAltitudeM:null,
    battery:telemetry?.connected&&fresh(telemetry.battery)?telemetry.battery.remainingPercent:null};
}
export function executionResult(execution){
  if(execution.phase==='completed')return execution.reachedDestination||execution.events?.some(e=>e.phase==='arrived')?'Destino alcançado · regresso e aterragem confirmados':execution.returnRequested?'Regresso antecipado · aterragem confirmada':'Missão terminada sem chegada ao destino';
  return {failed:'Missão falhou',connection_lost:'Ligação perdida · verificar o drone',manual_intervention:'Controlo assumido externamente'}[execution.phase]??'Missão em curso';
}

