import { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, date, useRealtime } from "./client.js";
import { WearableMap } from "./WearableMap.jsx";

const labels = {
  manual_sos: "SOS manual", automatic_alarm: "Emergência automática",
  cancelled: "Suspeita cancelada", heartbeat: "Heartbeat", reset_normal: "Confirmação RESET_NORMAL",
};
const initialMode = () => localStorage.getItem("guardian-wearable-mode") === "real" ? "real" : "simulated";
const exampleConfig = { latitude: 38.7223, longitude: -9.1393, gps_valid: true, bpm_valid: true, bpm_mean: 75, bpm_reference: 75, utc_valid: true, paused: false };

function contact(last, minutes, now) {
  if (!last) return "A aguardar primeiro contacto";
  return now - Date.parse(last) > minutes * 60000 ? "Contacto em falta" : "Contacto recebido";
}
function deviceContact(device, last, minutes, now) {
  if (device.source === "simulated" && device.simulation?.paused) return "Contacto interrompido (simulado)";
  return contact(last, minutes, now);
}
function EventDetails({ event }) {
  return <>
    <span>{labels[event.event_type]}</span>
    <small>Recebido: {date(event.received_at)}</small>
    <small>Hora GPS do evento: {date(event.event_time_utc)}</small>
    {event.event_id != null && <small>Evento #{event.event_id}</small>}
    {event.event_type === "automatic_alarm" || event.event_type === "cancelled" ? <small>
      {event.fall_detected ? "Possível queda · " : ""}
      {event.cardiac_change_detected ? "Possível alteração cardíaca · " : ""}
      {event.event_type === "cancelled" ? `Cancelado após ${event.cancel_elapsed_s} s` : ""}
    </small> : null}
    <small>BPM: {event.bpm_valid ? `${event.bpm_mean} · referência ${event.bpm_reference}` : "indisponível"}</small>
    <small>Localização: {event.gps_valid ? `${event.latitude.toFixed(6)}, ${event.longitude.toFixed(6)} · fix com ${event.gps_age_s} s` : "localização indisponível"}</small>
  </>;
}
function Incident({ incident, device, onAction, busy }) {
  const [outcome, setOutcome] = useState("");
  const reset = incident.resetRequest;
  const requestReset = () => {
    if (window.confirm("Confirmas que o operador avaliou a situação e quer enviar RESET_NORMAL para o wearable?"))
      onAction(`alerts/${incident.id}/reset-normal`, {});
  };
  return <article className="wearable-card wearable-incident">
    <div className="wearable-card-heading">
      <strong>{labels[incident.kind]} · {incident.deviceId}</strong>
      <span className={"badge " + (incident.resolvedAt ? "good" : "danger")}>{incident.resolvedAt ? "Encerrado" : "Emergência ativa"}</span>
    </div>
    <small>Recebido: {date(incident.createdAt)} · Hora GPS: {date(incident.eventTimeUtc)} · Evento #{incident.eventId}</small>
    {incident.kind === "automatic_alarm" && <small>
      {incident.fall_detected ? "Possível queda" : ""}
      {incident.fall_detected && incident.cardiac_change_detected ? " · " : ""}
      {incident.cardiac_change_detected ? "Possível alteração cardíaca" : ""}
    </small>}
    <small>{incident.location ? `GPS: ${incident.location.latitude.toFixed(6)}, ${incident.location.longitude.toFixed(6)} · idade ${incident.location.gps_age_s} s` : "Localização indisponível"}</small>
    <small>{incident.devEui ? `DevEUI: ${incident.devEui}` : "Dados fictícios"}</small>
    <small>{incident.acknowledged ? `Assumido por ${incident.acknowledgedBy}` : "Por assumir"}</small>
    {incident.outcome && <p>Resultado: {incident.outcome}</p>}
    {reset && <small className={reset.status === "confirmed" ? "good-text" : reset.status === "failed" ? "error-text" : ""}>
      RESET_NORMAL: {reset.status === "sending" ? "a enviar para a TTN…" : reset.status === "queued" ? "na fila TTN; à espera da confirmação do wearable" : reset.status === "confirmed" ? `confirmado pelo wearable em ${date(reset.confirmedAt)}` : `falhou — ${reset.error ?? "erro desconhecido"}`}
    </small>}
    {!incident.resolvedAt && <div className="wearable-actions">
      <button disabled={busy || incident.acknowledged} onClick={() => onAction(`alerts/${incident.id}/ack`, {})}>Assumir acompanhamento</button>
      {incident.source === "real" && <button disabled={busy || !incident.acknowledged || !device?.devEui || !device?.ttnDeviceId || ["sending", "queued", "confirmed"].includes(reset?.status)} onClick={requestReset}>Enviar RESET_NORMAL</button>}
      <input aria-label="Resultado do incidente" value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="Resultado para encerrar" maxLength={1000} />
      <button disabled={busy || !incident.acknowledged || outcome.trim().length < 5} onClick={() => onAction(`alerts/${incident.id}/close`, { outcome })}>Encerrar incidente</button>
    </div>}
    {incident.source === "real" && !incident.resolvedAt && (!device?.devEui || !device?.ttnDeviceId) && <small>Para habilitar RESET_NORMAL, associa o DevEUI e o ID do dispositivo na TTN na secção Dispositivos.</small>}
    <small>O incidente é encerrado pelo operador. O buzzer silenciar não altera este estado.</small>
  </article>;
}
function SimulationDevice({ device, onAction, busy }) {
  const [config, setConfig] = useState(device.simulation ?? exampleConfig);
  useEffect(() => setConfig(device.simulation ?? exampleConfig), [device.simulation]);
  const set = (key, value) => setConfig((old) => ({ ...old, [key]: value }));
  return <article className="wearable-card">
    <div className="wearable-card-heading"><strong>{device.name}</strong><small>{device.id}</small></div>
    <small>Estado local: {device.simulatedEmergencyActive ? "emergência ativa até reinício" : "normal"}</small>
    <div className="wearable-form-grid">
      <label>Latitude <input type="number" step="any" min="-90" max="90" value={config.latitude} onChange={(e) => set("latitude", Number(e.target.value))} /></label>
      <label>Longitude <input type="number" step="any" min="-180" max="180" value={config.longitude} onChange={(e) => set("longitude", Number(e.target.value))} /></label>
      <label>BPM médio <input type="number" min="1" max="250" value={config.bpm_mean} onChange={(e) => set("bpm_mean", Number(e.target.value))} /></label>
      <label>BPM de referência <input type="number" min="1" max="250" value={config.bpm_reference} onChange={(e) => set("bpm_reference", Number(e.target.value))} /></label>
    </div>
    <div className="wearable-actions">
      <label><input type="checkbox" checked={config.gps_valid} onChange={(e) => set("gps_valid", e.target.checked)} /> GPS válido</label>
      <label><input type="checkbox" checked={config.bpm_valid} onChange={(e) => set("bpm_valid", e.target.checked)} /> BPM válido</label>
      <label><input type="checkbox" checked={config.utc_valid ?? true} onChange={(e) => set("utc_valid", e.target.checked)} /> Hora GPS válida</label>
      <label><input type="checkbox" checked={config.paused} onChange={(e) => set("paused", e.target.checked)} /> Sem contacto periódico</label>
      <button disabled={busy} onClick={() => onAction(`simulator/${device.id}/configure`, config)}>Guardar estado</button>
      <button disabled={busy || !device.simulatedEmergencyActive} onClick={() => onAction(`simulator/${device.id}/restart`, {})}>Reiniciar wearable</button>
    </div>
    <p>Os eventos seguintes usam o estado guardado acima. O heartbeat periódico começa de imediato e depois ocorre a cada 30 minutos.</p>
    <div className="wearable-actions">
      <button disabled={busy} onClick={() => onAction(`simulator/${device.id}/event`, { event_type: "heartbeat" })}>Enviar heartbeat</button>
      <button disabled={busy} onClick={() => onAction(`simulator/${device.id}/event`, { event_type: "manual_sos" })}>Enviar SOS manual</button>
      <button disabled={busy} onClick={() => onAction(`simulator/${device.id}/event`, { event_type: "automatic_alarm", fall_detected: true })}>Enviar possível queda</button>
      <button disabled={busy} onClick={() => onAction(`simulator/${device.id}/event`, { event_type: "automatic_alarm", cardiac_change_detected: true })}>Enviar alteração cardíaca</button>
      <button disabled={busy} onClick={() => onAction(`simulator/${device.id}/event`, { event_type: "cancelled", fall_detected: true, cancel_elapsed_s: 3 })}>Registar cancelamento</button>
    </div>
  </article>;
}

export function WearableDashboard({ user, onLogout }) {
  const { state, connected } = useRealtime();
  const [mode, setMode] = useState(initialMode);
  const [page, setPage] = useState("Visão geral");
  const [deviceId, setDeviceId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [contactMinutes, setContactMinutes] = useState(75);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(timer); }, []);
  useEffect(() => setContactMinutes(state.contactMissingMinutes ?? 75), [state.contactMissingMinutes]);
  useEffect(() => localStorage.setItem("guardian-wearable-mode", mode), [mode]);
  const devices = useMemo(() => state.devices.filter((d) => d.source === mode), [state.devices, mode]);
  const ids = useMemo(() => new Set(devices.map((d) => d.id)), [devices]);
  const events = useMemo(() => state.telemetry.filter((e) => e.event_type && e.source === mode && ids.has(e.deviceId)).sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at)), [state.telemetry, mode, ids]);
  const incidents = useMemo(() => state.alerts.filter((a) => ["manual_sos", "automatic_alarm"].includes(a.kind) && a.source === mode && ids.has(a.deviceId)), [state.alerts, mode, ids]);
  const current = devices.find((d) => d.id === deviceId) ?? devices[0];
  const currentEvents = events.filter((e) => e.deviceId === current?.id);
  const open = incidents.filter((a) => !a.resolvedAt);
  const cancelled = events.filter((e) => e.event_type === "cancelled");
  async function action(path, body) {
    setBusy(true); setError("");
    try { await api(path, body); return true; }
    catch (e) { setError(e.message); return false; }
    finally { setBusy(false); }
  }
  const lastFor = (id) => events.find((e) => e.deviceId === id)?.received_at ?? null;
  return <div className="wearable-shell">
    <header className="wearable-header">
      <div><h1>LoRa Guardian</h1><p>Wearables · acompanhamento do operador</p></div>
      <div className="wearable-actions"><span>{connected ? "● Dashboard ligado" : "● A reconectar"}</span><span>{user.name}</span><button onClick={onLogout}>Sair</button></div>
    </header>
    <main className="wearable-content">
      <div className="wearable-toolbar">
        <div className="wearable-mode" role="group" aria-label="Modo do dashboard">
          <button className={mode === "simulated" ? "selected" : ""} onClick={() => { setMode("simulated"); setDeviceId(""); setPage("Visão geral"); }}>Simulação</button>
          <button className={mode === "real" ? "selected" : ""} onClick={() => { setMode("real"); setDeviceId(""); setPage("Visão geral"); }}>Real</button>
        </div>
        <nav className="wearable-nav" aria-label="Secções">{["Visão geral", "Dispositivos", "Monitorização", "Incidentes", "Histórico", ...(mode === "simulated" ? ["Simulador"] : [])].map((item) => <button key={item} className={page === item ? "selected" : ""} onClick={() => setPage(item)}>{item}</button>)}</nav>
      </div>
      <p className="wearable-banner">{mode === "simulated" ? "Modo de simulação — todos os eventos e valores são fictícios." : "Modo real — o operador pode enviar RESET_NORMAL pela API de downlinks TTN; o wearable confirma a mudança com um evento reset_normal associado à emergência."} A deteção de queda e alteração cardíaca é experimental, sem diagnóstico médico.</p>
      {error && <p className="error" role="alert">{error} <button onClick={() => setError("")}>Fechar</button></p>}
      {page === "Visão geral" && <>
        <div className="wearable-stats"><div><small>Dispositivos</small><strong>{devices.length}</strong></div><div><small>Emergências abertas</small><strong>{open.length}</strong></div><div><small>Cancelamentos auditados</small><strong>{cancelled.length}</strong></div><div><small>Contacto em falta</small><strong>{devices.filter((d) => deviceContact(d, lastFor(d.id), state.contactMissingMinutes ?? 75, now).includes("Contacto em falta") || d.simulation?.paused).length}</strong></div></div>
        <section className="panel wearable-panel"><h2>Posições recebidas</h2><WearableMap devices={devices} events={events} incidents={open} onSelect={(id) => { setDeviceId(id); setPage("Monitorização"); }} /><small>O mapa mostra apenas coordenadas de mensagens com GPS válido. Uma posição anterior pode estar desatualizada.</small></section>
        <section className="panel wearable-panel"><h2>Últimos eventos</h2>{events.slice(0, 8).map((e) => <div className="wearable-row" key={e.id}><strong>{state.devices.find((d) => d.id === e.deviceId)?.name ?? e.deviceId}</strong><EventDetails event={e} /></div>)}{!events.length && <p>A aguardar mensagens neste modo.</p>}</section>
      </>}
      {page === "Dispositivos" && <>
        <section className="panel wearable-panel"><h2>Contacto</h2><p>O wearable prevê um heartbeat a cada 30 minutos. O prazo seguinte indica quando assinalar contacto em falta; não garante entrega pontual.</p><div className="wearable-actions"><label>Prazo em minutos <input type="number" min="31" max="1440" value={contactMinutes} onChange={(e) => setContactMinutes(Number(e.target.value))} /></label><button disabled={busy} onClick={() => action("settings/contact", { minutes: contactMinutes })}>Guardar prazo</button></div></section>
        <section className="panel wearable-panel"><h2>Dispositivos {mode === "simulated" ? "simulados" : "reais"}</h2>{devices.map((d) => <div className="wearable-row" key={d.id}><strong>{d.name}</strong><small>{d.id}</small><small>Último contacto: {date(lastFor(d.id))} · {deviceContact(d, lastFor(d.id), state.contactMissingMinutes ?? 75, now)}</small>{mode === "real" && <><small>DevEUI associado: {d.devEui ?? "por associar"}</small><form className="wearable-actions" onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; const ok = await action(`devices/${d.id}/identity`, { devEui: new FormData(form).get("devEui"), ...(new FormData(form).get("ttnDeviceId") ? { ttnDeviceId: new FormData(form).get("ttnDeviceId") } : {}) }); if (ok) form.reset(); }}><input name="devEui" aria-label={`DevEUI de ${d.id}`} placeholder="DevEUI · 16 dígitos hexadecimais" required /><input name="ttnDeviceId" defaultValue={d.ttnDeviceId ?? ""} aria-label="ID do dispositivo TTN" placeholder="ID na TTN (ex.: wearable-01)" pattern="[a-z0-9][a-z0-9-]{1,34}[a-z0-9]" /><button disabled={busy}>Guardar identidade</button></form></>}</div>)}{!devices.length && <p>Sem dispositivos neste modo.</p>}<h3>Registar dispositivo</h3><form className="wearable-actions" onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; const data = new FormData(form); const ok = await action("devices", { id: data.get("id"), name: data.get("name"), source: mode, ...(mode === "real" && data.get("devEui") ? { devEui: data.get("devEui") } : {}) }); if (ok) form.reset(); }}><input name="id" aria-label="ID interno" placeholder="ID interno" pattern="[a-zA-Z0-9-]{1,64}" required /><input name="name" aria-label="Nome do dispositivo" placeholder="Nome do dispositivo" required maxLength={80} />{mode === "real" && <input name="devEui" aria-label="DevEUI" placeholder="DevEUI · opcional" />}<button disabled={busy}>Registar</button></form></section>
      </>}
      {page === "Monitorização" && <section className="panel wearable-panel"><div className="wearable-card-heading"><h2>Monitorização</h2><select aria-label="Dispositivo" value={current?.id ?? ""} onChange={(e) => setDeviceId(e.target.value)}>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>{current ? <>
        <p>{current.name} · Último contacto: {date(lastFor(current.id))} · {deviceContact(current, lastFor(current.id), state.contactMissingMinutes ?? 75, now)}</p>
        <p>Localização atual: {(() => { const e = currentEvents[0]; return e?.gps_valid ? `${e.latitude.toFixed(6)}, ${e.longitude.toFixed(6)} · recebida ${date(e.received_at)} · idade do fix ${e.gps_age_s} s` : "localização indisponível"; })()}</p>
        <div className="wearable-chart">{currentEvents.some((e) => e.bpm_valid) ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={currentEvents.filter((e) => e.bpm_valid).slice(0, 40).reverse().map((e) => ({ time: new Date(e.received_at).toLocaleTimeString("pt-PT"), bpm: e.bpm_mean }))}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="time" /><YAxis domain={[0, 250]} /><Tooltip /><Area dataKey="bpm" stroke="#40d4ad" fill="#40d4ad22" /></AreaChart></ResponsiveContainer> : <p>Sem BPM válido recebido.</p>}</div>
        <h3>Eventos recebidos</h3>{currentEvents.map((e) => <div className="wearable-row" key={e.id}><EventDetails event={e} /></div>)}{!currentEvents.length && <p>A aguardar mensagens.</p>}
      </> : <p>Sem dispositivos neste modo.</p>}</section>}
      {page === "Incidentes" && <section className="panel wearable-panel"><h2>Emergências abertas</h2>{open.map((a) => <Incident key={a.id} incident={a} device={devices.find((d) => d.id === a.deviceId)} onAction={action} busy={busy} />)}{!open.length && <p>Sem emergências abertas neste modo.</p>}</section>}
      {page === "Histórico" && <section className="panel wearable-panel"><h2>Histórico e auditoria</h2><p>Cancelamentos não abrem incidentes e podem chegar sem alerta anterior.</p>{events.filter((e) => e.event_type !== "heartbeat").map((e) => <div className="wearable-row" key={e.id}><strong>{e.deviceId}</strong><EventDetails event={e} /></div>)}{!events.length && <p>Sem eventos neste modo.</p>}<h3>Incidentes encerrados</h3>{incidents.filter((a) => a.resolvedAt).map((a) => <Incident key={a.id} incident={a} device={devices.find((d) => d.id === a.deviceId)} onAction={action} busy={busy} />)}</section>}
      {page === "Simulador" && mode === "simulated" && <section className="panel wearable-panel"><div className="wearable-card-heading"><div><h2>Simular mensagens FPort 3</h2><p>Cada dispositivo tem posição, BPM e contacto independentes.</p></div><button disabled={busy} onClick={() => action("simulator/running", { running: !state.running })}>{state.running ? "Pausar heartbeats periódicos" : "Retomar heartbeats periódicos"}</button></div><div className="wearable-grid">{devices.map((d) => <SimulationDevice key={d.id} device={d} onAction={action} busy={busy} />)}</div></section>}
    </main>
  </div>;
}
