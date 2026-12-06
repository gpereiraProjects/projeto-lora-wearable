import {useEffect,useState} from 'react';
import {api,date} from './client.js';
import {DroneMap} from './DroneMap.jsx';
import {terminalPhases as terminal,missionTracking,executionResult} from './missionTracking.js';
const labels={checking:'A verificar o simulador',guided:'A preparar o modo de voo',arming:'A armar o SITL',taking_off:'A descolar',outbound:'A caminho do técnico',arrived:'Destino alcançado',returning:'A regressar',landing:'A aterrar',completed:'Concluída',interrupted:'Interrompida; a avaliar regresso',failed:'Falhou',connection_lost:'Ligação perdida',manual_intervention:'Controlo assumido externamente'};
export function DroneExecutionPanel({mission=null}){
  const [state,setState]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false),[returnConfirmed,setReturnConfirmed]=useState(false);
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{let stopped=false,timer;
    setState(null);setConfirmed(false);setReturnConfirmed(false);
    async function refresh(){try{const data=await api('drone/execution'+(mission?`?missionId=${encodeURIComponent(mission.id)}`:''));if(!stopped){setState(data);setError('');}}catch(e){if(!stopped)setError(e.message);}finally{if(!stopped)timer=setTimeout(refresh,1000);}}
    const clock=setInterval(()=>setNow(Date.now()),1000);
    void refresh();return()=>{stopped=true;clearTimeout(timer);clearInterval(clock);};
  },[mission?.id]);
  const execution=state?.execution,matching=execution&&(!mission||execution.missionId===mission.id);
  const active=!!state?.activeMissionId;
  const running=matching&&!terminal.has(execution.phase);
  const tracking=missionTracking(execution,error?null:state?.telemetry,Math.max(now,Date.now()));
  const metric=(value,suffix)=>Number.isFinite(value)&&value>=0?`${value.toLocaleString('pt-PT',{maximumFractionDigits:1})} ${suffix}`:'—';
  const ready=state?.enabled&&mission?.incidentId&&mission.status==='approved_for_simulation'&&!mission.executedAt&&mission.expiresAt>Date.now()&&!active&&execution?.missionId!==mission.id;
  async function execute(){if(!ready||!confirmed||busy)return;setBusy(true);setError('');try{setState(await api(`drone/missions/${mission.id}/execute`,{confirmation:`EXECUTAR SIMULADOR ${mission.id}`}));setConfirmed(false);}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function returnHome(){if(!execution||!returnConfirmed||busy)return;setBusy(true);setError('');try{setState(await api(`drone/missions/${execution.missionId}/return`,{confirmation:`REGRESSAR SIMULADOR ${execution.missionId}`}));setReturnConfirmed(false);}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <section className="dispatch-review drone-execution" aria-label="Execução no simulador">
    <h3>Execução no simulador</h3>
    <p>{mission?'A confirmação de execução inicia armamento, descolagem, ida ao destino, regresso e aterragem apenas no ArduCopter SITL local verificado.':'Os controlos para iniciar o voo aparecem no alerta depois de aprovar a missão. Nesta área podes acompanhar o voo ativo e pedir o regresso antecipado.'}</p>
    {!state?.enabled&&<p>Execução desativada na configuração do backend.</p>}
    {error&&<p className="orange" role="alert">{error}</p>}
    {ready&&<><p>Destino aprovado: <span className="operator-identifier">{mission.destination.latitude.toFixed(6)}, {mission.destination.longitude.toFixed(6)}</span> · Altitude relativa: {mission.destination.relativeAltitudeM} m.</p><label className="dispatch-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>Confirmo que quero iniciar agora este voo no SITL. O simulador vai armar e descolar.</label><button className="primary" disabled={!confirmed||busy} onClick={execute}>{busy?'A verificar e iniciar…':'Executar no simulador'}</button></>}
    {matching?<><strong role="status">{labels[execution.phase]??execution.phase}</strong><small>Missão: <span className="operator-identifier">{execution.missionId}</span> · Início: {date(execution.startedAt)}</small>
      <ol className="mission-flight-steps" aria-label="Progresso da missão">{[['taking_off','Descolagem'],['outbound','Viagem'],['arrived','No destino'],['returning','Regresso'],['completed','Aterrado']].map(([phase,label])=><li key={phase} aria-current={execution.phase===phase?'step':undefined} className={execution.events.some(e=>e.phase===phase)?'reached':''}>{label}</li>)}</ol>
      {running&&!tracking.positionFresh&&<p className="orange" role="alert">Telemetria sem atualização recente. A posição e as distâncias atuais não estão disponíveis.</p>}
      {running?<div className="drone-metrics"><article><small>{tracking.returning?'Distância ao ponto de partida':'Distância ao técnico'}</small><strong>{metric(tracking.distance,'m')}</strong></article><article><small>Altura relativa</small><strong>{metric(tracking.altitude,'m')}</strong></article><article><small>Bateria</small><strong>{metric(tracking.battery,'%')}</strong></article></div>:<p className="mission-flight-result" role="status">{executionResult(execution)}{execution.endedAt&&<> · {date(execution.endedAt)}</>}</p>}
      {tracking.positionFresh&&<><DroneMap latitude={tracking.position.latitude} longitude={tracking.position.longitude} destination={execution.destination} home={execution.home} destinationLabel="Técnico · destino aprovado"/><small>Verde: drone atual · Âmbar: técnico · Contorno escuro: partida{!running?' · Posição atual do drone, não reprodução do voo':''}</small></>}
      {execution.error&&<p className="orange">{execution.error}</p>}
      {running&&<div className="mission-return-control"><label className="dispatch-confirm"><input type="checkbox" checked={returnConfirmed} onChange={e=>setReturnConfirmed(e.target.checked)} disabled={busy||execution.returnRequested||tracking.returning}/>Confirmo que quero pedir regresso ao ponto de descolagem com aterragem.</label><button disabled={!returnConfirmed||busy||execution.returnRequested||tracking.returning} onClick={returnHome}>{tracking.returning?'Regresso em curso':execution.returnRequested?'Regresso solicitado':'Regressar no simulador'}</button></div>}
      <details><summary>Fases e ocorrências</summary>{execution.events.map((event,index)=><p key={index}>{date(event.at)} · {event.detail}</p>)}</details>
    </>:<p>{active?'Outra missão está em execução. Acompanha-a na página Drone.':mission&&!mission.incidentId?'A execução está disponível para missões ligadas a alertas.':mission?'Nenhuma execução desta missão iniciada.':'Nenhuma execução iniciada.'}</p>}
    {matching&&['connection_lost','manual_intervention','failed'].includes(execution.phase)&&<p>Verifica o estado no Mission Planner. Não há retoma automática nem repetição de armamento ou descolagem.</p>}
  </section>;
}

