import { randomUUID } from 'node:crypto';
// Experimental SITL criteria; these are not aircraft manufacturer limits.
export const PROFILE = Object.freeze({ name:'SITL experimental', maxDistanceM:500, maxWindMs:5, maxGustMs:8,
  maxPrecipitationMm:0, minVisibilityM:1000, minTemperatureC:0, maxTemperatureC:40, minBatteryPercent:30 });
export const validPoint = p => !!p && Number.isFinite(p.latitude) && Math.abs(p.latitude)<=90 && Number.isFinite(p.longitude) && Math.abs(p.longitude)<=180;
export function distanceM(a,b) {
  if (!validPoint(a)||!validPoint(b)) return null;
  const rad=x=>x*Math.PI/180;
  const h=Math.sin(rad(b.latitude-a.latitude)/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}
export class WeatherProvider {
  cache=new Map();
  constructor(fetcher=fetch, clock=Date.now) { this.fetcher=fetcher; this.clock=clock; }
  async get(point) {
    if (!validPoint(point)) return {available:false,error:'Localização indisponível'};
    const key=`${point.latitude.toFixed(4)},${point.longitude.toFixed(4)}`, old=this.cache.get(key);
    if(old && old.expires>this.clock()) return old.promise;
    if(this.cache.size>=128) this.cache.delete(this.cache.keys().next().value);
    const promise=this.load(point).catch(()=>({available:false,error:'Serviço meteorológico indisponível; condições por validar.'}));
    this.cache.set(key,{promise,expires:this.clock()+300000}); return promise;
  }
  async load(point) {
    // GPS sharing with Open-Meteo explicitly authorized by the user; four decimal places only.
    const url=new URL('https://api.open-meteo.com/v1/forecast');
    url.search=new URLSearchParams({latitude:point.latitude.toFixed(4),longitude:point.longitude.toFixed(4),
      current:'temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,weather_code,is_day',hourly:'visibility',
      wind_speed_unit:'ms',timeformat:'unixtime',timezone:'UTC',forecast_days:'1'}).toString();
    const response=await this.fetcher(url,{signal:AbortSignal.timeout(6000)});
    if(!response.ok) throw new Error('Weather HTTP error');
    const body=await response.json(), c=body.current, hourly=body.hourly, now=this.clock();
    if(!c||!Array.isArray(hourly?.time)||!hourly.time.length) throw new Error('Missing weather');
    const i=hourly.time.reduce((best,t,index)=>Math.abs(t*1000-now)<Math.abs(hourly.time[best]*1000-now)?index:best,0);
    const w={available:true,source:'Open-Meteo',modelEstimate:true,fetchedAt:now,validAt:c.time*1000,visibilityAt:hourly.time[i]*1000,
      temperatureC:c.temperature_2m,windMs:c.wind_speed_10m,gustMs:c.wind_gusts_10m,precipitationMm:c.precipitation,
      weatherCode:c.weather_code,visibilityM:hourly.visibility?.[i],isDay:c.is_day===1};
    if(!['validAt','visibilityAt','temperatureC','windMs','gustMs','precipitationMm','weatherCode','visibilityM'].every(k=>Number.isFinite(w[k])) ||
      ![0,1].includes(c.is_day)||w.windMs<0||w.gustMs<0||w.precipitationMm<0||w.visibilityM<0||
      Math.abs(now-w.validAt)>1800000||Math.abs(now-w.visibilityAt)>5400000) throw new Error('Invalid or old weather');
    return w;
  }
}
export function evaluateDispatch(alert,drone,weather,now=Date.now()) {
  const blockers=[], p=PROFILE, destination=alert.location;
  const fresh=v=>!!v&&Number.isFinite(v.receivedAt)&&now-v.receivedAt>=-5000&&now-v.receivedAt<=5000;
  if(alert.resolvedAt) blockers.push('O incidente está encerrado.');
  if(!validPoint(destination)||destination.source!=='device') blockers.push('O alerta não tem coordenadas GPS do dispositivo.');
  const captured=Date.parse(destination?.capturedAt);
  if(!Number.isFinite(captured)||now-captured>300000||captured-now>30000||destination?.historical) blockers.push('A posição do técnico não está confirmada nos últimos 5 minutos.');
  if(!drone.enabled||!drone.connected||!fresh(drone.heartbeat)) blockers.push('Sem heartbeat recente do drone.');
  if(!drone.positionFresh||!fresh(drone.position)||!validPoint(drone.position)||!drone.gpsFresh||!fresh(drone.gps)||drone.gps.fixType<3) blockers.push('O drone não tem posição e GPS 3D recentes.');
  if(drone.heartbeat?.armed) blockers.push('O drone já está armado; rever a situação antes de preparar a missão.');
  if(!fresh(drone.battery)||!Number.isFinite(drone.battery?.remainingPercent)) blockers.push('Bateria do drone sem leitura recente.');
  else if(drone.battery.remainingPercent<p.minBatteryPercent) blockers.push(`Bateria abaixo de ${p.minBatteryPercent}%.`);
  const distance=distanceM(drone.position,destination);
  if(distance!==null&&distance>p.maxDistanceM) blockers.push(`Destino fora do limite simulado de ${p.maxDistanceM} m.`);
  for(const [label,w] of [['Local do técnico',weather.technician],['Local do drone',weather.drone]]) {
    if(!w?.available||!Number.isFinite(w.validAt)||Math.abs(now-w.validAt)>1800000||!Number.isFinite(w.visibilityAt)||Math.abs(now-w.visibilityAt)>5400000||
      !['temperatureC','windMs','gustMs','precipitationMm','visibilityM','weatherCode'].every(k=>Number.isFinite(w[k]))) {blockers.push(`${label}: meteorologia indisponível ou antiga.`);continue;}
    if(w.windMs>p.maxWindMs) blockers.push(`${label}: vento acima de ${p.maxWindMs} m/s.`);
    if(w.gustMs>p.maxGustMs) blockers.push(`${label}: rajadas acima de ${p.maxGustMs} m/s.`);
    if(w.precipitationMm>p.maxPrecipitationMm) blockers.push(`${label}: precipitação prevista.`);
    if(w.visibilityM<p.minVisibilityM) blockers.push(`${label}: visibilidade inferior a ${p.minVisibilityM} m.`);
    if(w.temperatureC<p.minTemperatureC||w.temperatureC>p.maxTemperatureC) blockers.push(`${label}: temperatura fora de ${p.minTemperatureC}–${p.maxTemperatureC} °C.`);
    if(![0,1,2,3].includes(w.weatherCode)) blockers.push(`${label}: condição meteorológica adversa.`);
    if(!w.isDay) blockers.push(`${label}: noite fora do perfil de simulação.`);
  }
  return {alertId:alert.id,evaluatedAt:now,expiresAt:now+30000,destination,dronePosition:drone.position,distanceM:distance,
    roundTripDistanceM:distance===null?null:distance*2,weather,profile:p,canPrepareSimulation:blockers.length===0,
    realFlightValidated:false,executionEnabled:false,status:blockers.length?'blocked':'simulation_conditions_met',blockers,
    limitations:['Meteorologia estimada nos dois extremos; percurso e vento à altitude de voo não avaliados.',
      'Autonomia de ida e volta, obstáculos, terreno, comunicação e autorizações de voo por validar.',
      'Limites experimentais do SITL; não representam capacidades do RoboMaster TT ou de uma aeronave real.'],decision:alert.droneDecision??null};
}
export function mountDispatchRoutes(app,{engine,drone,missions,weather,user,change,executionEnabled=false}) {
  const testAlerts=new Set();
  const getAlert=id=>{const a=engine.alerts.find(a=>a.id===id);if(!a) throw new Error('Incidente não encontrado');return a;};
  app.post('/api/simulator/drone-nearby-alert',async(q,r)=>{
    if(q.body?.confirmTest!==true) throw new Error('Confirma explicitamente o cenário de teste');
    const s=drone.snapshot(),now=Date.now();
    if(engine.storage!=='memory'||!s.simulationOnly||!s.readOnly) throw new Error('Cenário disponível apenas na demonstração em memória com adaptador SITL de leitura');
    if(!s.connected||!s.heartbeat||now-s.heartbeat.receivedAt>5000||!s.positionFresh||!s.gpsFresh||!s.gps||now-s.gps.receivedAt>5000||s.gps.fixType<3||!validPoint(s.position)||now-s.position.receivedAt>5000) throw new Error('Liga o SITL e aguarda uma posição GPS recente');
    if(s.heartbeat?.armed) throw new Error('O SITL deve estar desarmado');
    let created;
    await change(()=>{
      const deviceId='GUARDIAN-DRONE-TEST';
      let d=engine.devices.find(d=>d.id===deviceId);
      if(d&&d.source!=='simulated') throw new Error('O dispositivo de teste não é simulado');
      if(engine.activeSession(deviceId)) throw new Error('Termina a sessão ativa do técnico de teste antes de mudar a sua localização');
      if(engine.alerts.some(a=>a.deviceId===deviceId&&!a.resolvedAt)) throw new Error('Já existe um alerta de teste aberto; encerra-o antes de criar outro');
      const latitude=s.position.latitude+(s.position.latitude>89.99?-1:1)*0.0009;
      if(!d){d={id:deviceId,name:'GPS de teste perto do drone',source:'simulated',faults:[],lastSeen:null,latest:null};engine.devices.push(d);}
      if(!engine.technicians.some(t=>t.deviceId===deviceId)) engine.technicians.push({id:'T-DRONE-TEST',name:'Técnico de teste · perto do drone',email:'teste-drone@guardian.local',deviceId});
      d.simulationOrigin={latitude,longitude:s.position.longitude};
      const gps={fix:true,...d.simulationOrigin,capturedAt:new Date(now).toISOString(),accuracy:1,satellites:10};
      d.lastGpsFix=gps;d.gpsReport=gps;d.lastSeen=gps.capturedAt;
      created=engine.incident(d,'sos',now);
      created.testScenario={kind:'nearby-drone-fair-weather',expiresAt:now+300000,description:'TESTE: GPS do técnico e meteorologia fictícios; apenas aprovação simulada.'};
      created.events.push({id:randomUUID(),at:gps.capturedAt,detail:'Cenário de teste criado pelo operador: técnico simulado a cerca de 100 m do drone e meteorologia fictícia favorável.'});
    });
    testAlerts.add(created.id);
    r.status(201).json({alertId:created.id,location:created.location,testScenario:created.testScenario});
  });
  async function assess(id) {
    const a=getAlert(id),s=drone.snapshot();
    const isTest=testAlerts.has(id)&&a.testScenario?.kind==='nearby-drone-fair-weather'&&engine.devices.find(d=>d.id===a.deviceId)?.source==='simulated';
    const now=Date.now();
    const testWeather={available:true,source:'Cenário fictício de teste',synthetic:true,modelEstimate:false,fetchedAt:now,validAt:now,visibilityAt:now,
      temperatureC:20,windMs:1,gustMs:2,precipitationMm:0,weatherCode:0,visibilityM:10000,isDay:true};
    const invalidTest={available:false,error:'Cenário de teste não ativo neste arranque; cria um novo alerta de teste.'};
    const [technician,origin]=isTest?[{...testWeather},{...testWeather}]:a.testScenario?[{...invalidTest},{...invalidTest}]:await Promise.all([weather.get(a.location),weather.get(s.position)]);
    const latest=drone.snapshot();
    // Weather at the origin is valid only while the drone remains near that origin.
    const alert=getAlert(id);
    const evaluation=evaluateDispatch(alert,latest,{technician,drone:distanceM(s.position,latest.position)>50?{available:false,error:'O drone mudou de local durante a consulta'}:origin});
    if(isTest&&now>=a.testScenario.expiresAt){evaluation.blockers.push('Cenário de teste expirado; cria outro alerta de teste.');evaluation.canPrepareSimulation=false;evaluation.status='blocked';}
    return {...evaluation,executionEnabled,testScenario:isTest?a.testScenario:null,
      mission:structuredClone(missions.missions.get(alert.droneDecision?.missionId)??null)};
  }
  app.get('/api/alerts/:id/drone-assessment',async(q,r)=>r.json(await assess(q.params.id)));
  app.post('/api/alerts/:id/drone-decision',async(q,r)=>{
    const id=String(q.params.id),body=q.body??{},operator=user(q);
    if(!['do_not_send','prepare_simulation'].includes(body.decision)) throw new Error('Decisão inválida');
    if(body.reviewed!==true) throw new Error('Revisão explícita do operador obrigatória');
    if(body.decision==='do_not_send'&&(typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.length>500)) throw new Error('Indica um motivo entre 5 e 500 caracteres');
    let assessment=null;
    if(body.decision==='prepare_simulation') {
      assessment=await assess(id);
      if(!assessment.canPrepareSimulation) throw new Error('Preparação bloqueada: '+assessment.blockers.join(' '));
    }
    let created=null,previousMission=null,previousStatus;
    try {
      await change(()=>{
        const alert=getAlert(id);
        if(alert.resolvedAt) throw new Error('O incidente está encerrado');
        const old=missions.missions.get(alert.droneDecision?.missionId);
        if(old?.execution&&!['completed','failed','connection_lost','manual_intervention'].includes(old.execution.phase)) throw new Error('Missão em voo: usa a opção Regressar no simulador, sem cancelar o registo do alerta');
        if(body.decision==='prepare_simulation') {
          if(!evaluateDispatch(alert,drone.snapshot(),assessment.weather).canPrepareSimulation) throw new Error('As condições mudaram; volta a avaliar');
          if(old&&['draft','approved_for_simulation'].includes(old.status)&&old.expiresAt>Date.now()) throw new Error('Já existe uma missão para este alerta; revê a missão existente');
          created=missions.create({latitude:alert.location.latitude,longitude:alert.location.longitude,relativeAltitudeM:body.relativeAltitudeM},operator);
          Object.assign(missions.missions.get(created.id),{incidentId:id,deviceId:alert.deviceId});
          created=structuredClone(missions.missions.get(created.id));
        } else if(old) {previousMission=old;previousStatus=old.status;old.status='cancelled';}
        const decision={decision:body.decision,by:operator.id,at:new Date().toISOString(),reason:body.decision==='do_not_send'?body.reason.trim():null,
          missionId:created?.id??null,assessment:assessment?{evaluatedAt:assessment.evaluatedAt,distanceM:assessment.distanceM,weather:assessment.weather,profile:assessment.profile}:null};
        alert.droneDecision=decision;
        alert.events.push({id:randomUUID(),at:decision.at,detail:body.decision==='do_not_send'?`Drone: não enviar. ${decision.reason}`:`Drone: rascunho simulado ${created.id} preparado por ${operator.id}.`});
      });
    } catch(e) {if(created) missions.missions.delete(created.id);if(previousMission) previousMission.status=previousStatus;throw e;}
    r.json({decision:getAlert(id).droneDecision,mission:created});
  });
  const beforeApproval = async mission=>{
    if(!mission?.incidentId) return;
    const assessment=await assess(mission.incidentId),alert=getAlert(mission.incidentId);
    if(alert.droneDecision?.decision!=='prepare_simulation'||alert.droneDecision.missionId!==mission.id||!assessment.canPrepareSimulation) throw new Error('Aprovação bloqueada: '+(assessment.blockers.join(' ')||'A decisão do incidente mudou'));
  };
  beforeApproval.forgetAlerts = ids => { for (const id of ids) testAlerts.delete(id); };
  return beforeApproval;
}
