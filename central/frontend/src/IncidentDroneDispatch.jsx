import { useEffect, useState } from "react";
import { api, date } from "./client.js";
import { DroneExecutionPanel } from "./DroneExecutionPanel.jsx";
import {executionResult} from './missionTracking.js';

const n=(value,digits=1)=>Number.isFinite(value)?value.toLocaleString('pt-PT',{maximumFractionDigits:digits}):'—';
function WeatherCard({title,weather,point}) {
  return <article className="dispatch-weather-card"><h4>{title}</h4>
    <small>{point?`${n(point.latitude,6)}, ${n(point.longitude,6)}`:'Sem coordenadas'}</small>
    {weather?.available?<>
      <div className="dispatch-weather-values"><span>Temperatura<strong>{n(weather.temperatureC)} °C</strong></span><span>Vento a 10 m<strong>{n(weather.windMs)} m/s</strong></span><span>Rajadas a 10 m<strong>{n(weather.gustMs)} m/s</strong></span><span>Precipitação<strong>{n(weather.precipitationMm)} mm</strong></span><span>Visibilidade<strong>{n(weather.visibilityM/1000)} km</strong></span><span>Período<strong>{weather.isDay?'Dia':'Noite'}</strong></span></div>
      <small>Modelo: {date(weather.validAt)} · Visibilidade: {date(weather.visibilityAt)}</small>
    </>:<p className="orange">{weather?.error??'A aguardar meteorologia'}</p>}
  </article>;
}
export function IncidentDroneDispatch({alert,autoOpen=false}) {
  const [open,setOpen]=useState(autoOpen),[data,setData]=useState(null),[error,setError]=useState('');
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now());
  const [altitude,setAltitude]=useState('10'),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[declining,setDeclining]=useState(false);
  const [mission,setMission]=useState(null),[decision,setDecision]=useState(null);
  async function refresh() {
    setLoading(true);setError('');
    try {const result=await api(`alerts/${alert.id}/drone-assessment`);setData(result);setDecision(result.decision);setMission(result.mission);}
    catch(e){setError(e.message);}finally{setLoading(false);}
  }
  useEffect(()=>{
    if(!open||alert.resolvedAt)return;
    let stopped=false,timer;
    async function poll(){
      setLoading(true);
      try{const result=await api(`alerts/${alert.id}/drone-assessment`);if(!stopped){setData(result);setDecision(result.decision);setMission(result.mission);setError('');}}
      catch(e){if(!stopped)setError(e.message);}
      finally{if(!stopped){setLoading(false);timer=setTimeout(poll,20000);}}
    }
    void poll();const clock=setInterval(()=>setNow(Date.now()),1000);
    return()=>{stopped=true;clearTimeout(timer);clearInterval(clock);};
  },[open,alert.id,alert.resolvedAt]);
  const evaluatedRecently=!!data&&now<data.expiresAt&&!error;
  const canPrepare=evaluatedRecently&&data.canPrepareSimulation&&!alert.resolvedAt;
  const effectiveDecision=decision??alert.droneDecision;
  const hasMission=mission&&['draft','approved_for_simulation'].includes(mission.status)&&(mission.expiresAt>now||mission.executedAt);
  async function decide(type){
    if(busy||!confirm)return;
    setBusy(true);setError('');
    try{
      const result=await api(`alerts/${alert.id}/drone-decision`,{decision:type,reviewed:true,relativeAltitudeM:Number(altitude),reason});
      setDecision(result.decision);setMission(result.mission);setConfirm(false);setDeclining(false);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function approve(){
    if(!mission||!confirm||!canPrepare||busy)return;
    setBusy(true);setError('');
    try{setMission(await api(`drone/missions/${mission.id}/approve`,{confirmation:`APROVAR SIMULACAO ${mission.id}`}));setConfirm(false);}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const history=alert.droneExecutions??[];
  const flightHistory=history.length>0&&<div className="dispatch-review"><h4>Histórico de missões do alerta</h4>{[...history].reverse().map(e=><article key={e.id}><strong>{executionResult(e)}</strong><small>Início: {date(e.startedAt)}{e.endedAt?` · Fim: ${date(e.endedAt)}`:''}</small>{e.error&&<p className="orange">{e.error}</p>}<details><summary>Ocorrências da missão</summary>{e.events.map((event,i)=><p key={i}>{date(event.at)} · {event.detail}</p>)}</details></article>)}</div>;
  if(alert.resolvedAt)return <>{effectiveDecision&&<p className="dispatch-closed">Drone: {effectiveDecision.decision==='do_not_send'?'não enviar':'preparação simulada registada'} · {date(effectiveDecision.at)}</p>}{flightHistory}</>;
  return <section className="dispatch-panel" aria-label="Avaliação de envio do drone">
    <div className="dispatch-heading"><div><h3>Apoio por drone</h3><p>Destino: localização GPS registada neste alerta.</p></div><button onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{open?'Ocultar avaliação':'Avaliar envio do drone'}</button></div>
    {open&&<div className="dispatch-body">
      {flightHistory}
      {alert.testScenario&&<p className="orange"><strong>TESTE FICTÍCIO:</strong> técnico simulado perto do drone. Meteorologia favorável de teste, não corresponde ao tempo real. Exclusivo do simulador.</p>}
      {loading&&!data&&<p role="status">A consultar o drone e as condições nos dois locais…</p>}
      {error&&<p className="orange" role="alert">{error}</p>}
      {data&&<>
        <div className="dispatch-verdict" role="status"><strong>{canPrepare?'Condições compatíveis com preparação simulada':'Preparação bloqueada ou por validar'}</strong><span>Viagem real: ainda não validada · {data.executionEnabled?'execução apenas no SITL com confirmação separada':'execução desativada'}</span></div>
        <p>Distância em linha reta: <strong>{n(data.distanceM,0)} m</strong> · Ida e volta: <strong>{n(data.roundTripDistanceM,0)} m</strong>. A autonomia necessária ainda não está calculada.</p>
        <small>GPS do técnico obtido em {date(data.destination?.capturedAt)} · Avaliação: {date(data.evaluatedAt)}</small>
        {!evaluatedRecently&&<p className="orange">Atualiza a avaliação antes de decidir preparar o envio.</p>}
        {!!data.blockers.length&&<ul className="dispatch-blockers">{data.blockers.map(text=><li key={text}>{text}</li>)}</ul>}
        <div className="dispatch-weather"><WeatherCard title="Local do técnico" weather={data.weather.technician} point={data.destination}/><WeatherCard title="Local do drone" weather={data.weather.drone} point={data.dronePosition}/></div>
        <p className="dispatch-source">{data.testScenario?'Meteorologia fictícia gerada exclusivamente para este cenário. Não foi consultado o Open-Meteo para este alerta.':<>Estimativas de <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>; não são medições locais. Coordenadas enviadas com 4 casas decimais.</>}</p>
        <details><summary>Critérios e limites desta avaliação</summary><p>Perfil SITL experimental: até {data.profile.maxDistanceM} m; vento ≤ {data.profile.maxWindMs} m/s; rajadas ≤ {data.profile.maxGustMs} m/s; sem precipitação; visibilidade ≥ {data.profile.minVisibilityM} m; temperatura {data.profile.minTemperatureC}–{data.profile.maxTemperatureC} °C; bateria ≥ {data.profile.minBatteryPercent}%; apenas de dia.</p><ul>{data.limitations.map(text=><li key={text}>{text}</li>)}</ul></details>
      </>}
      <div><button disabled={loading||busy} onClick={refresh}>{loading?'A atualizar…':'Atualizar condições'}</button></div>
      {effectiveDecision&&<p className="dispatch-decision" role="status">Decisão: <strong>{effectiveDecision.decision==='do_not_send'?'Não enviar':'Preparar envio simulado'}</strong> · {date(effectiveDecision.at)} · {effectiveDecision.by}{effectiveDecision.reason?` · ${effectiveDecision.reason}`:''}</p>}
      {!declining&&hasMission?<div className="dispatch-review"><h4>{mission.status==='approved_for_simulation'?'Missão aprovada para simulação':'Rever envio simulado para este alerta'}</h4><p>Destino: {n(mission.destination.latitude,6)}, {n(mission.destination.longitude,6)} · Altitude relativa: {mission.destination.relativeAltitudeM} m · Validade: {date(mission.expiresAt)}</p>
        {mission.status==='draft'?<><label className="dispatch-confirm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>Revi o alerta, o destino e as condições. Aprovo apenas a missão simulada, sem iniciar voo.</label><button className="primary" onClick={approve} disabled={busy||!confirm||!canPrepare}>Aprovar envio simulado</button></>:<DroneExecutionPanel mission={mission} />}
      </div>:!declining&&<div className="dispatch-review"><label>Altitude relativa para simulação (m)<input type="number" min="2" max="50" step="0.1" value={altitude} onChange={e=>setAltitude(e.target.value)} disabled={busy}/></label><label className="dispatch-confirm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>Quero preparar um envio simulado para o GPS deste alerta. A decisão de voo será revista separadamente.</label><button className="primary" disabled={busy||!confirm||!canPrepare||altitude.trim()===''||!Number.isFinite(Number(altitude))||Number(altitude)<2||Number(altitude)>50} onClick={()=>decide('prepare_simulation')}>Preparar envio simulado</button></div>}
      {declining?<div className="dispatch-review"><label>Motivo para não enviar<textarea maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label><label className="dispatch-confirm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>Confirmo que não quero enviar o drone para este alerta.</label><div className="actions"><button disabled={busy||!confirm||reason.trim().length<5} onClick={()=>decide('do_not_send')}>Registar decisão de não enviar</button><button disabled={busy} onClick={()=>{setDeclining(false);setConfirm(false);}}>Voltar</button></div></div>:<button disabled={busy} onClick={()=>{setDeclining(true);setConfirm(false);}}>Não enviar o drone</button>}
    </div>}
  </section>;
}
