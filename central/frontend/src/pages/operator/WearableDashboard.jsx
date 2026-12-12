import { CustomSelect } from "../../components/CustomSelect.jsx";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Activity, Bell, Check, ClipboardList, Copy, FlaskConical, History, Layers, LayoutDashboard, LogOut, Plane, Radio, Users } from "lucide-react";
import { api, date, useRealtime } from "../../services/client.js";
import { OperatorOverview, Origin } from "./OperatorOverview.jsx";
import { OperatorDevices } from "./OperatorDevices.jsx";
import { OperatorTechnicians } from "./OperatorTechnicians.jsx";
import { TelloMissionPanel } from "../../drones/TelloMissionPanel.jsx";
import { TaskCatalog, WearableAssignmentPanel, WearableWorkPanel } from "./WearableWorkPanel.jsx";
import { BrandMark } from "../../components/BrandMark.jsx";
import { SourceBadge, sourceLabel } from "../../components/SourceBadge.jsx";
import { downloadSimulationReport, stopSimulationAndDownloadReport, useSimulationObservations } from "../../services/enterpriseSimulation.js";
import { formatWorkLocation, taskName, wearableAssociation, wearableContact } from "../../utils/work.js";
import { elapsedSince, sortOpenEmergencies } from "../../utils/incidentPriority.js";
import { filterIncidentQueue, prioritizeAcknowledgedIncidents } from "../../utils/incidentTriage.js";
import { defaultOperatorView, readOperatorView, saveOperatorView } from "../../utils/operatorView.js";
import { operatorActionLabel, operatorEntityKey } from "../../utils/operatorActions.js";
import { OperatorActionFeedback } from "../../components/OperatorActionFeedback.jsx";
import { RecordPagination, RecordWindowControls } from "../../components/RecordWindowControls.jsx";
import { recordWindow } from "../../utils/recordWindow.js";
import { duration, fieldHeartRate, fieldPosition, overviewIndex } from "../../utils/overviewTelemetry.js";
import { eventLabels as labels } from "../../utils/eventLabels.js";
import { compactSimId, eventCauses, eventHeartRateLine, shortDateTime } from "../../utils/operatorPresentation.js";
import { useOperatorList } from "../../hooks/useOperatorList.js";
import "../../styles/OperatorDashboard.css";

const sections = [
  { name: "Visão geral", icon: LayoutDashboard, description: "Acompanha o estado dos wearables e os alertas abertos." },
  { name: "Dispositivos", icon: Radio, description: "Consulta o último contacto e gere os wearables deste modo." },
  { name: "Monitorização", icon: Activity, description: "Consulta o contacto, a localização e os eventos de cada wearable." },
  { name: "Trabalhos", icon: ClipboardList, description: "Acompanha os prazos dos técnicos e gere os tipos de trabalho." },
  { name: "Técnicos", icon: Users, description: "Cria contas para os técnicos acederem ao dashboard." },
  { name: "Incidentes", icon: Bell, description: "Acompanha emergências e trabalhos que ultrapassaram o prazo." },
  { name: "Drone", icon: Plane, description: "Acompanha o simulador ArduPilot e consulta o GPS do módulo ESP32 RoboMaster TT." },
  { name: "Histórico", icon: History, description: "Consulta ocorrências anteriores e o desfecho de cada incidente." },
  { name: "Simulador", icon: FlaskConical, description: "Ensaia cenários sem utilizar um wearable físico." },
];

const navigationGroups = [
  { label: "Operação", pages: ["Visão geral", "Incidentes", "Trabalhos", "Monitorização", "Histórico"] },
  { label: "Gestão", pages: ["Dispositivos", "Técnicos"] },
  { label: "Ensaio", pages: ["Drone", "Simulador"] },
];

const initialMode = () => {
  const saved = localStorage.getItem("guardian-wearable-mode");
  return saved === "real" || saved === "simulated" ? saved : "both";
};
const matchesSource = (source, mode) => mode === "both" || source === mode;
const exampleConfig = { latitude: 38.7223, longitude: -9.1393, gps_valid: true, bpm_valid: true, bpm_mean: 75, bpm_reference: 75, utc_valid: true, paused: false };

const contactLabel = {
  waiting: "A aguardar primeiro contacto",
  missing: "Contacto em falta",
  recent: "Contacto recebido",
};
function deviceContact(device, last, minutes, now) {
  if (device.simulationEndedAt) return "Ensaio terminado";
  if (device.simulationRunId && device.simulatedEmergencyActive) return "Em emergência · heartbeats suspensos";
  if (device.source === "simulated" && device.simulation?.paused) return "Contacto interrompido (simulado)";
  return contactLabel[wearableContact(last, minutes, now)];
}
function MonitorDeviceIdentity({ device }) {
  const [copyState, setCopyState] = useState("");
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(device.devEui);
      setCopyState("copied");
    } catch { setCopyState("unavailable"); }
  }
  return <div className="lg-monitor-identity">
    <span className="operator-identifier" title={device.id}>{compactSimId(device.id)}</span>
    {device.devEui && <>
      <span aria-hidden="true">·</span>
      <span className="lg-monitor-deveui">DevEUI
        <code className="operator-identifier">{device.devEui}</code>
        <button type="button" className="lg-copy-button" onClick={copy} aria-label="Copiar DevEUI" title="Copiar DevEUI">
          {copyState === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </button>
      </span>
    </>}
    {copyState && <span className="lg-monitor-copy-feedback" role="status">{copyState === "copied" ? "DevEUI copiado." : "Não foi possível copiar. Seleciona o identificador para o copiares."}</span>}
  </div>;
}

function EventDetails({ event, operational = false, now }) {
  if (operational) {
    const position = fieldPosition(event, now);
    return <>
      <div className="lg-event-heading"><strong>{labels[event.event_type] ?? event.event_type}</strong>
        {event.event_id != null && <span>Evento <span className="operator-identifier">#{event.event_id}</span></span>}
      </div>
      <small>Recebido: <time dateTime={event.received_at}>{date(event.received_at)}</time></small>
      <small>Hora GPS do evento: {date(event.event_time_utc)}</small>
      {eventCauses(event) && <small>{eventCauses(event)}</small>}
      {eventHeartRateLine(event) && <small className="lg-number">{eventHeartRateLine(event)}</small>}
      <small>Localização: {position.valid ? <>
        <span className="operator-identifier">{position.coordinates}</span>
        {position.age != null && <> · idade do fix: {duration(position.age)}</>}
      </> : position.fix}</small>
    </>;
  }
  return <>
    <span>{labels[event.event_type]}</span>
    <small>Recebido: {date(event.received_at)}</small>
    <small>Hora GPS do evento: {date(event.event_time_utc)}</small>
    {event.event_id != null && <small>Evento <span className="operator-identifier">#{event.event_id}</span></small>}
    {eventCauses(event) && <small>{eventCauses(event)}</small>}
    <small className="lg-number">{eventHeartRateLine(event) ?? "BPM: sem leitura válida"}</small>
    <small>Localização: {event.gps_valid ? <><span className="operator-identifier">{event.latitude.toFixed(6)}, {event.longitude.toFixed(6)}</span> · posição GPS confirmada há {event.gps_age_s} s</> : "localização indisponível"}</small>
  </>;
}
function Incident({ incident, device, work, technician, workDevice, tasks, onAction, busy, status, now }) {
  const [outcome, setOutcome] = useState("");
  const [confirmingReset, setConfirmingReset] = useState(false);
  const resetButton = useRef(null);
  const cancelButton = useRef(null);
  const confirmationId = useId();
  const resetHelpId = useId();
  const outcomeId = useId();
  const overdue = incident.kind === "overdue";
  const canReset = !overdue && incident.source === "real";
  const task = incident.task ?? work?.task;
  const site = incident.site ?? work?.site;
  const plannedLocation = incident.plannedLocation ?? work?.plannedLocation;
  const location = incident.location ?? plannedLocation;
  const technicianId = incident.technicianId ?? work?.technicianId;
  const reset = incident.resetRequest;
  const resetDisabled = !incident.acknowledged || !device?.devEui || !device?.ttnDeviceId ||
    ["sending", "queued", "confirmed"].includes(reset?.status);
  useEffect(() => {
    if (confirmingReset) cancelButton.current?.focus();
  }, [confirmingReset]);
  const cancelReset = () => {
    setConfirmingReset(false);
    resetButton.current?.focus();
  };
  const nextAction = incident.resolvedAt ? "Acompanhamento concluído" : !incident.acknowledged
    ? "Ação seguinte: assumir acompanhamento" : canReset && reset?.status === "failed"
      ? "Ação seguinte: verificar falha do RESET_NORMAL" : "Ação seguinte: avaliar e encerrar o incidente";
  const priority = incident.resolvedAt ? "Encerrado" : overdue ? "Atraso" : incident.acknowledged
    ? "Em acompanhamento" : incident.source === "simulated" ? "Ensaio por assumir" : "Alta · por assumir";
  return <article id={`operator-incident-${incident.id}`} tabIndex={-1} className="wearable-card wearable-incident" data-tone={incident.resolvedAt ? "" : overdue ? "warning" : "danger"}>
    <div className="wearable-card-heading">
      <strong>{overdue ? "Prazo do trabalho ultrapassado" : `${labels[incident.kind]} · ${technician?.name ?? technicianId ?? device?.name ?? incident.deviceId}`}</strong>
      <div className="operator-buttons">
        <SourceBadge source={incident.source ?? work?.deviceSource ?? device?.source} />
        <span className={`badge ${incident.resolvedAt ? "good" : overdue ? "work-badge-warning" : "danger"}`}>
          {incident.resolvedAt ? "Encerrado" : overdue ? "Alerta de atraso" : "Emergência ativa"}
        </span>
      </div>
    </div>
    <div className="operator-incident-summary">
      <span><strong>{incident.resolvedAt ? "Estado" : "Prioridade"}</strong>{priority}</span>
      <span><strong>{incident.resolvedAt ? "Encerrado em" : "Tempo decorrido"}</strong>{incident.resolvedAt ? shortDateTime(incident.resolvedAt) : elapsedSince(incident.createdAt, now)}<small>Recebido: {shortDateTime(incident.createdAt)}</small></span>
      <span><strong>Localização</strong>{site ?? "Local de trabalho indisponível"}<small>{location ? <span className="operator-identifier">{formatWorkLocation(location)}</span> : "Sem posição GPS ou ponto marcado"}</small></span>
    </div>
    <p className="operator-incident-next">{nextAction}</p>
    {reset && <small className={reset.status === "confirmed" ? "good-text" : reset.status === "failed" ? "error-text" : ""}>
      RESET_NORMAL: {reset.status === "sending" ? "a enviar para a TTN…" : reset.status === "queued" ? "na fila TTN; à espera da confirmação do wearable" : reset.status === "confirmed" ? `confirmado pelo wearable em ${date(reset.confirmedAt)}` : `falhou — ${reset.error ?? "erro desconhecido"}`}
    </small>}
    {!incident.resolvedAt && <div className="operator-incident-controls">
      {!incident.acknowledged ? <button className="primary" disabled={busy} onClick={() => onAction(`alerts/${incident.id}/ack`, {})}>Assumir acompanhamento</button> : <>
        {canReset && <div>
          <button ref={resetButton} aria-expanded={confirmingReset} aria-describedby={resetHelpId} disabled={busy || resetDisabled} onClick={() => {
            if (confirmingReset) cancelReset();
            else setConfirmingReset(true);
          }}>Enviar RESET_NORMAL</button>
          <small id={resetHelpId} className="operator-term-help">Comando para o wearable sair do estado de emergência; confirma primeiro que a situação foi avaliada.</small>
          {confirmingReset && <div className="operator-reset-confirmation" role="group" aria-labelledby={confirmationId} onKeyDown={(event) => {
            if (event.key === "Escape") cancelReset();
          }}>
            <p id={confirmationId}>Confirma que avaliaste a situação antes de enviares o comando para o wearable.</p>
            <div className="operator-buttons">
              <button ref={cancelButton} type="button" onClick={cancelReset}>Cancelar</button>
              <button type="button" className="primary" disabled={busy || resetDisabled} onClick={async () => {
                if (await onAction(`alerts/${incident.id}/reset-normal`, {})) cancelReset();
              }}>Confirmar envio</button>
            </div>
          </div>}
        </div>}
        <form className="operator-incident-outcome" onSubmit={(event) => {
          event.preventDefault();
          if (!busy && outcome.trim().length >= 5) onAction(`alerts/${incident.id}/close`, { outcome });
        }}>
          <label htmlFor={outcomeId}>Resultado do acompanhamento
            <input id={outcomeId} aria-describedby={`${outcomeId}-hint`} value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={1000} />
            <small id={`${outcomeId}-hint`}>Escreve pelo menos 5 caracteres para encerrar o incidente.</small>
          </label>
          <button disabled={busy || outcome.trim().length < 5}>Encerrar incidente</button>
        </form>
      </>}
    </div>}
    <OperatorActionFeedback status={status} />
    <details className="operator-details operator-incident-technical">
      <summary>Detalhes técnicos e do trabalho</summary>
      <div className="operator-incident-technical-content">
        <small>{technicianId ? `Técnico: ${technician?.name ?? technicianId}` : "Sem técnico associado"}</small>
        {site && <small>Trabalho: {task ? `${taskName(tasks, task)} · ` : ""}{site}</small>}
        {plannedLocation && <small>Ponto marcado: <span className="operator-identifier">{formatWorkLocation(plannedLocation)}</span></small>}
        {overdue ? <>
          <small>Fim previsto no alerta: {date(incident.expectedEndAt ?? work?.expectedEndAt)} · Detetado: {date(incident.createdAt)}</small>
          {work?.endedAt && <small>Trabalho terminado às {date(work.endedAt)}</small>}
          {work && !work.endedAt && incident.expectedEndAt && work.expectedEndAt !== incident.expectedEndAt && (
            <small>Fim previsto atual: {date(work.expectedEndAt)}</small>
          )}
          <small>{work
            ? work.deviceId ? `Wearable: ${workDevice?.name ?? work.deviceId}` : wearableAssociation(work).label
            : incident.deviceId ?? "Wearable não associado"}</small>
        </> : <>
          <small>Recebido: {date(incident.createdAt)} · Hora GPS: {date(incident.eventTimeUtc)} · Evento #{incident.eventId}</small>
          {incident.kind === "automatic_alarm" && <small>
            {incident.fall_detected ? "Possível queda" : ""}
            {incident.fall_detected && incident.cardiac_change_detected ? " · " : ""}
            {incident.cardiac_change_detected ? "Possível alteração cardíaca" : ""}
          </small>}
          <small>{incident.location ? <>GPS: <span className="operator-identifier">{formatWorkLocation(incident.location)}</span> · idade {incident.location.gps_age_s} s</> : "Localização indisponível"}</small>
          <small>{incident.devEui ? <>DevEUI: <span className="operator-identifier">{incident.devEui}</span></> : "Dados fictícios"}</small>
        </>}
        <small>{incident.acknowledged ? `Assumido por ${incident.acknowledgedBy}` : "Por assumir"}</small>
        {incident.outcome && <p>Resultado: {incident.outcome}</p>}
      </div>
    </details>
    {canReset && !incident.resolvedAt && (!device?.devEui || !device?.ttnDeviceId) && <small>Para habilitar RESET_NORMAL, associa o DevEUI e o ID do dispositivo na TTN na secção Dispositivos.</small>}
    {!overdue && !incident.resolvedAt && <small>O incidente é encerrado pelo operador. O silenciamento do buzzer não altera este estado.</small>}
  </article>;
}
function SimulationDevice({ device, onAction, busy, status, draft, setDraft }) {
  const config = draft ?? device.simulation ?? exampleConfig;
  const set = (key, value) => setDraft((old) => ({
    ...(old ?? device.simulation ?? exampleConfig), [key]: value,
  }));
  const sendEvent = (event) => onAction(`simulator/${device.id}/event`, event);
  const alarmDisabled = busy || device.simulatedEmergencyActive;
  const fallUnavailable = device.simulation?.accelerometerAvailable === false;
  const cardiacUnavailable = device.simulation?.bpm_valid === false;
  return <div className="wearable-card lg-simulation-device">
    <small className="operator-identifier">{device.id}</small>
    <fieldset className="lg-simulation-group">
      <legend>Estado e comunicação</legend>
      <div className="lg-simulation-checks">
        <label><input type="checkbox" checked={config.bpm_valid} onChange={(e) => set("bpm_valid", e.target.checked)} /> ECG / BPM válido</label>
        <label><input type="checkbox" checked={config.accelerometerAvailable ?? true} onChange={(e) => set("accelerometerAvailable", e.target.checked)} /> Acelerómetro disponível</label>
        <label><input type="checkbox" checked={config.paused} onChange={(e) => set("paused", e.target.checked)} /> Interromper comunicação periódica</label>
      </div>
      <div className="wearable-form-grid">
        <label>BPM médio <input type="number" min="1" max="250" value={config.bpm_mean} onChange={(e) => set("bpm_mean", Number(e.target.value))} /></label>
        <label>BPM de referência <input type="number" min="1" max="250" value={config.bpm_reference} onChange={(e) => set("bpm_reference", Number(e.target.value))} /></label>
      </div>
    </fieldset>
    <fieldset className="lg-simulation-group">
      <legend>Localização e GPS</legend>
      <div className="wearable-form-grid">
        <label>Latitude <input className="operator-identifier" type="number" step="any" min="-90" max="90" value={config.latitude} onChange={(e) => set("latitude", Number(e.target.value))} /></label>
        <label>Longitude <input className="operator-identifier" type="number" step="any" min="-180" max="180" value={config.longitude} onChange={(e) => set("longitude", Number(e.target.value))} /></label>
      </div>
      <div className="lg-simulation-checks">
        <label><input type="checkbox" checked={config.gps_valid} onChange={(e) => set("gps_valid", e.target.checked)} /> GPS válido</label>
        <label><input type="checkbox" checked={config.utc_valid ?? true} onChange={(e) => set("utc_valid", e.target.checked)} /> Hora GPS válida</label>
      </div>
    </fieldset>
    <div className="operator-buttons">
      <button className="primary" disabled={busy || !draft} onClick={async () => {
        if (await onAction(`simulator/${device.id}/configure`, config)) setDraft(null);
      }}>Guardar estado</button>
      <button disabled={busy || !device.simulatedEmergencyActive} onClick={() => onAction(`simulator/${device.id}/restart`, {})}>Reiniciar wearable</button>
    </div>
    {status?.path !== `simulator/${device.id}/event` && <OperatorActionFeedback status={status} />}
    <fieldset className="lg-simulation-group">
      <legend>Disparo de eventos</legend>
      <p>Guarda o estado e envia um heartbeat (mensagem periódica de estado) para observar imediatamente as alterações de GPS e ECG.</p>
      <div className="wearable-actions lg-simulation-events">
        <button disabled={busy} onClick={() => sendEvent({ event_type: "heartbeat" })}>Enviar heartbeat</button>
        <button disabled={alarmDisabled} onClick={() => sendEvent({ event_type: "manual_sos" })}>Forçar SOS manual</button>
        <button disabled={alarmDisabled || fallUnavailable} onClick={() => sendEvent({ event_type: "automatic_alarm", fall_detected: true })}>Forçar queda</button>
        <button disabled={alarmDisabled || cardiacUnavailable} onClick={() => sendEvent({ event_type: "automatic_alarm", cardiac_change_detected: true })}>Forçar alteração cardíaca</button>
        <button disabled={alarmDisabled || fallUnavailable || cardiacUnavailable} onClick={() => sendEvent({ event_type: "automatic_alarm", fall_detected: true, cardiac_change_detected: true })}>Forçar ambas as causas</button>
        <button disabled={alarmDisabled || fallUnavailable} onClick={() => sendEvent({ event_type: "cancelled", fall_detected: true, cancel_elapsed_s: 3 })}>Registar cancelamento</button>
      </div>
      {status?.path === `simulator/${device.id}/event` && <OperatorActionFeedback status={status} />}
    </fieldset>
  </div>;
}

function Simulator({ devices, onAction, busyFor, statusFor, simulation, onStop }) {
  const [drafts, setDrafts] = useState({});
  const list = useOperatorList(devices, { limit: 20, scope: simulation.id, text: (device) => `${device.name} ${device.id} ${compactSimId(device.id)}` });
  return <div className="lg-simulator">
    <section className="panel wearable-panel lg-simulation-global" aria-labelledby="simulation-controls-title">
      <div className="wearable-card-heading"><h2 id="simulation-controls-title">Controlos do ensaio</h2><SourceBadge source="simulated" /></div>
      <p>{simulation.jobs} trabalhos criados · {devices.length} wearables neste ensaio.</p>
      <div className="operator-buttons"><button type="button" disabled={busyFor("simulation")} onClick={onStop}>Terminar simulação e descarregar relatório</button></div>
      <OperatorActionFeedback status={statusFor("simulation")} />
      {devices.length > 0 && <label>Pesquisar por nome ou ID
        <input type="search" placeholder="Ex.: Leonor Costa ou SIM-…" value={list.query} onChange={(e) => list.setQuery(e.target.value)} />
      </label>}
    </section>
    <section className="lg-simulation-list" aria-labelledby="simulation-devices-title">
      <h2 id="simulation-devices-title">Wearables simulados ({devices.length})</h2>
      <p className="operator-list-count" role="status">{list.total} de {devices.length} wearables · {list.items.length} nesta página</p>
      <div className="lg-simulation-grid">
      {list.items.map((device) => (
        <details key={device.id} className="panel operator-details lg-simulation-wearable">
          <summary>
            <strong>{device.name}</strong>
            <SourceBadge source="simulated" />
            {device.simulatedEmergencyActive && " · Emergência ativa"}
            {device.simulation?.paused && " · Comunicação interrompida"}
          </summary>
          <SimulationDevice device={device} onAction={onAction} busy={busyFor(`simulator/${device.id}`)} status={statusFor(`simulator/${device.id}`)}
            draft={drafts[device.id] ?? null} setDraft={(update) => setDrafts((current) => ({ ...current,
              [device.id]: typeof update === "function" ? update(current[device.id] ?? null) : update,
            }))} />
        </details>
      ))}
      </div>
      {!list.total && <p className="operator-empty">Nenhum wearable corresponde à pesquisa.</p>}
      <RecordPagination value={list} onChange={list.setPage} label="wearables simulados" />
    </section>
  </div>;
}

export function WearableDashboard({ user, onLogout, themeControl }) {
  const { state, connected, ready, applySnapshot } = useRealtime();
  const [mode, setMode] = useState(initialMode);
  const [view, setView] = useState(() => {
    try { return readOperatorView(window.sessionStorage, user.id, sections.map((section) => section.name)); }
    catch { return { ...defaultOperatorView }; }
  });
  const { page, deviceId } = view;
  const phase2 = ["Incidentes", "Dispositivos", "Monitorização"].includes(page);
  const phase3 = ["Trabalhos", "Técnicos", "Histórico"].includes(page);
  const phase4 = ["Drone", "Simulador"].includes(page);
  const [triage, setTriage] = useState({ urgency: "all", device: "", status: "all", search: "" });
  const [monitorPage, setMonitorPage] = useState(1);
  const [monitorWindow, setMonitorWindow] = useState({ from: "", to: "", limit: 25 });
  const [historyWindow, setHistoryWindow] = useState({ from: "", to: "", limit: 25 });
  const [historyPages, setHistoryPages] = useState({ events: 1, incidents: 1, works: 1 });
  const changeHistoryWindow = (update) => {
    setHistoryWindow(update);
    setHistoryPages({ events: 1, incidents: 1, works: 1 });
  };
  const [operationState, setOperationState] = useState({});
  const operationLocks = useRef(new Set());
  const [incidentToFocus, setIncidentToFocus] = useState(null);
  const [now, setNow] = useState(Date.now());
  const pageHeading = useRef(null);
  const navigate = useCallback((nextPage) => {
    setView((current) => ({ ...current, page: nextPage }));
  }, []);
  const setDeviceId = useCallback((id) => setView((current) => ({ ...current, deviceId: id })), []);
  const selectDevice = useCallback((id) => {
    setDeviceId(id);
    navigate("Monitorização");
  }, [navigate]);
  const previousPage = useRef(page);
  useEffect(() => {
    if (previousPage.current !== page) {
      pageHeading.current?.focus();
      previousPage.current = page;
    }
  }, [page]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(timer); }, []);
  useEffect(() => localStorage.setItem("guardian-wearable-mode", mode), [mode]);
  useEffect(() => {
    try { saveOperatorView(window.sessionStorage, user.id, view); } catch { /* Armazenamento indisponível. */ }
  }, [user.id, view]);
  useEffect(() => {
    if (ready && deviceId && !state.devices.some((device) => device.id === deviceId)) setDeviceId("");
  }, [ready, deviceId, state.devices, setDeviceId]);
  const devices = useMemo(() => state.devices.filter((d) => matchesSource(d.source, mode)), [state.devices, mode]);
  const ids = useMemo(() => new Set(devices.map((d) => d.id)), [devices]);
  const devicesById = new Map(state.devices.map((device) => [device.id, device]));
  const techniciansById = new Map(state.technicians.map((technician) => [technician.id, technician]));
  const sessionsById = new Map(state.sessions.map((work) => [work.id, work]));
  const workSource = (work) => work?.deviceSource ?? devicesById.get(work?.deviceId)?.source;
  const incidentSource = (alert) => alert.source ?? workSource(sessionsById.get(alert.sessionId)) ?? devicesById.get(alert.deviceId)?.source;
  const modeSessions = state.sessions.filter((work) => matchesSource(workSource(work), mode));
  const pendingAssignments = state.sessions.filter((work) => !work.endedAt && !work.deviceId && work.associationCandidates?.length);
  const visibleAssignments = pendingAssignments.filter((work) => matchesSource(workSource(work), mode));
  const sourceEvents = useMemo(() => state.telemetry.filter((e) => e.event_type && matchesSource(e.source, mode)).sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at)), [state.telemetry, mode]);
  const events = useMemo(() => sourceEvents.filter((event) => ids.has(event.deviceId)), [sourceEvents, ids]);
  const incidents = useMemo(() => state.alerts.filter((a) => ["manual_sos", "automatic_alarm"].includes(a.kind) && matchesSource(a.source, mode)), [state.alerts, mode]);
  const overdue = state.alerts.filter((alert) => alert.kind === "overdue" &&
    matchesSource(alert.source ?? workSource(sessionsById.get(alert.sessionId)) ?? devicesById.get(alert.deviceId)?.source, mode),
  );
  const simulation = state.enterpriseSimulation;
  const simulationActive = Boolean(simulation && !simulation.endedAt);
  const isSimulatorPage = page === "Simulador";
  const simulationDevices = simulationActive ? state.devices.filter((device) =>
    device.source === "simulated" && device.simulationRunId === simulation.id,
  ) : [];
  useEffect(() => {
    if (ready && isSimulatorPage && !simulationActive) navigate("Visão geral");
  }, [ready, isSimulatorPage, simulationActive, navigate]);
  useSimulationObservations(simulation, incidents, mode !== "real" && page !== "Drone");
  const current = devices.find((d) => d.id === deviceId) ?? devices[0];
  const currentEvents = events.filter((e) => e.deviceId === current?.id);
  const monitorEvents = recordWindow(currentEvents, monitorWindow, (event) => event.received_at, monitorPage);
  const monitorIndex = useMemo(() => overviewIndex(devices, events), [devices, events]);
  const latestEvent = monitorIndex.latest.get(current?.id);
  const monitorHeartRate = fieldHeartRate(current, latestEvent);
  useEffect(() => setMonitorPage(1), [current?.id, mode]);
  const monitorPosition = fieldPosition(latestEvent, now);
  const allOpenEmergencies = sortOpenEmergencies(state.alerts, incidentSource);
  const open = allOpenEmergencies.filter((alert) => matchesSource(incidentSource(alert), mode));
  const leadingEmergency = allOpenEmergencies[0];
  const allOpenOverdue = state.alerts.filter((alert) => alert.kind === "overdue" && !alert.resolvedAt);
  const incidentDevice = (alert) => String(alert.deviceId ?? sessionsById.get(alert.sessionId)?.deviceId ?? "__unassigned__");
  const incidentSearchText = (alert) => {
    const work = sessionsById.get(alert.sessionId);
    const device = devicesById.get(alert.deviceId ?? work?.deviceId);
    const technician = techniciansById.get(alert.technicianId ?? work?.technicianId);
    return [alert.id, alert.eventId, alert.kind, labels[alert.kind], alert.fall_detected && "queda",
      alert.cardiac_change_detected && "alteração cardíaca", technician?.name, device?.name, device?.id,
      work?.site, alert.site, alert.location?.latitude, alert.location?.longitude, alert.acknowledgedBy].filter(Boolean).join(" ");
  };
  const filteredQueue = filterIncidentQueue([...allOpenEmergencies, ...allOpenOverdue], { ...triage, source: mode }, incidentSource, incidentDevice, incidentSearchText);
  const filteredOpen = prioritizeAcknowledgedIncidents(filteredQueue.filter((alert) => alert.kind !== "overdue"));
  const filteredOverdue = filteredQueue.filter((alert) => alert.kind === "overdue");
  const incidentDeviceOptions = [...new Set([...allOpenEmergencies, ...allOpenOverdue].map(incidentDevice))]
    .map((id) => ({ id, name: id === "__unassigned__" ? "Sem wearable associado" : devicesById.get(id)?.name ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-PT"));
  useEffect(() => {
    if (ready && triage.device && !incidentDeviceOptions.some((option) => option.id === triage.device)) {
      setTriage((current) => ({ ...current, device: "" }));
    }
  }, [ready, triage.device, incidentDeviceOptions]);
  useEffect(() => {
    if (incidentToFocus == null || page !== "Incidentes" || !ready || !filteredOpen.some((alert) => alert.id === incidentToFocus)) return;
    const target = document.getElementById(`operator-incident-${incidentToFocus}`);
    target?.focus();
    target?.scrollIntoView({ block: "start" });
    setIncidentToFocus(null);
  }, [incidentToFocus, page, mode, ready, filteredOpen]);
  const openOverdue = overdue.filter((alert) => !alert.resolvedAt);
  const inspectedEvents = sourceEvents.filter((event) => event.event_type !== "heartbeat");
  const closedIncidents = [...incidents, ...overdue].filter((alert) => alert.resolvedAt)
    .sort((a, b) => Date.parse(b.resolvedAt) - Date.parse(a.resolvedAt));
  const historyEvents = recordWindow(inspectedEvents, historyWindow, (event) => event.received_at, historyPages.events);
  const historyIncidents = recordWindow(closedIncidents, historyWindow, (alert) => alert.resolvedAt, historyPages.incidents);
  const endedWorks = modeSessions.filter((work) => work.endedAt)
    .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
  const historyWorks = recordWindow(endedWorks, historyWindow, (work) => work.endedAt, historyPages.works);
  const historyPagination = (key, value, label) => <RecordPagination value={value} label={label}
    onChange={(page) => setHistoryPages((current) => ({ ...current, [key]: page }))} />;
  const busyFor = (path) => Boolean(operationState[operatorEntityKey(path)]?.pending);
  const statusFor = (path) => operationState[operatorEntityKey(path)];
  async function runOperatorAction(path, request, onError, label = operatorActionLabel(path)) {
    const key = operatorEntityKey(path);
    if (operationLocks.current.has(key)) return false;
    operationLocks.current.add(key);
    setOperationState((current) => ({ ...current, [key]: { path, pending: true, message: `Em curso: ${label}.` } }));
    try {
      await request();
      setOperationState((current) => ({ ...current, [key]: { path, pending: false, message: path === "simulation" && label === "iniciar a simulação" ? "Simulação iniciada." : `Concluído: ${label}.` } }));
      return true;
    } catch (e) {
      const message = e.message || "Tenta novamente.";
      setOperationState((current) => ({ ...current, [key]: { path, pending: false, error: true, message: `Falha ao ${label}: ${message}` } }));
      if (onError) onError(message);
      return false;
    }
    finally { operationLocks.current.delete(key); }
  }
  function action(path, body, onError) {
    return runOperatorAction(path, () => api(path, body), onError, operatorActionLabel(path, body));
  }
  function deleteDevice(id, onError) {
    return runOperatorAction(`devices/${id}`, async () => {
      const result = await api(`devices/${encodeURIComponent(id)}`, undefined, { method: "DELETE" });
      applySnapshot(result.state);
      setView((current) => current.deviceId === id ? { ...current, deviceId: "" } : current);
    }, onError, "eliminar o wearable");
  }
  function renderIncident(incident) {
    const work = sessionsById.get(incident.sessionId);
    return <Incident key={incident.id} incident={incident}
      device={devicesById.get(incident.deviceId)} work={work}
      technician={techniciansById.get(incident.technicianId ?? work?.technicianId)}
      workDevice={devicesById.get(work?.deviceId)} tasks={state.tasks} onAction={action}
      busy={busyFor(`alerts/${incident.id}`)} status={statusFor(`alerts/${incident.id}`)} now={now} />;
  }
  const lastFor = (id) => devicesById.get(id)?.lastSeen ?? null;
  const contactLimit = state.contactMissingMinutes ?? 11;
  const contactStatus = (device) => deviceContact(device, lastFor(device.id), contactLimit, now);
  const missingCount = devices.filter((device) => contactStatus(device) === "Contacto em falta" || device.simulation?.paused).length;
  const section = sections.find(({ name }) => name === page);
  const isDronePage = page === "Drone";
  const isTechniciansPage = page === "Técnicos";
  const showSourceFilter = !isDronePage && !isSimulatorPage && !isTechniciansPage && page !== "Incidentes";
  const incidentsCount = open.length + openOverdue.length;
  async function controlSimulation() {
    return runOperatorAction("simulation", async () => {
      if (!Object.hasOwn(state, "enterpriseSimulation"))
        throw new Error("O backend em execução ainda não suporta a simulação empresarial. Reinicia-o para carregar a versão atual.");
      if (simulationActive) {
        await stopSimulationAndDownloadReport(simulation.id);
      } else {
        await api("simulation/start", {});
      }
    }, null, simulationActive ? "terminar a simulação e descarregar o relatório" : "iniciar a simulação");
  }

  async function downloadLastReport() {
    return runOperatorAction("simulation-report", () => downloadSimulationReport(state.lastSimulationReportId));
  }

  function changeMode(nextMode) {
    if (mode === nextMode) return;
    setMode(nextMode);
    setHistoryPages({ events: 1, incidents: 1, works: 1 });
  }

  function openIncident(incident) {
    const source = incidentSource(incident);
    setTriage({ urgency: "all", device: "", status: "all", search: "" });
    setIncidentToFocus(incident.id);
    if (!matchesSource(source, mode)) changeMode(source === "real" || source === "simulated" ? source : "both");
    navigate("Incidentes");
  }

  return <div className="wearable-shell operator-shell operator-v2-shell">
    <a className="operator-skip-link" href="#operator-main">Saltar para o conteúdo</a>
    <header className="wearable-header lg-chrome">
      <div className="guardian-wordmark">
        <BrandMark size={44} />
        <div><strong>LoRa Guardian</strong><small>Área do operador</small></div>
      </div>
      <div className="operator-header-actions">
        <span className="operator-connection" data-connected={connected} role="status">
          <span aria-hidden="true" />{connected ? "Ligação à central ativa" : ready ? "A restabelecer ligação" : "A ligar à central"}
        </span>
        <span className="operator-user">{user.name}</span>
        {themeControl}
        <button type="button" onClick={onLogout}><LogOut size={16} aria-hidden="true" /> Sair</button>
      </div>
    </header>
    <div className="operator-layout">
      <nav className="operator-nav lg-chrome" aria-label="Secções do operador">
        {navigationGroups.map(({ label, pages }) => (
          <div className="operator-nav-group" role="group" aria-labelledby={`operator-nav-${label}`} key={label}>
            <h2 id={`operator-nav-${label}`}>{label}</h2>
            {pages.filter((name) => name !== "Simulador" || simulationActive).map((name) => {
              const { icon: Icon } = sections.find((section) => section.name === name);
              return <button type="button" key={name} aria-current={page === name ? "page" : undefined} onClick={() => navigate(name)}>
                <Icon size={18} aria-hidden="true" />
                <span>{name}</span>
                {name === "Trabalhos" && pendingAssignments.length > 0 &&
                  <span className="operator-nav-count" aria-label={`${pendingAssignments.length} atribuições a confirmar`}>{pendingAssignments.length}</span>}
                {name === "Incidentes" && incidentsCount > 0 && <span className="operator-nav-count" aria-label={`${incidentsCount} incidentes abertos`}>{incidentsCount}</span>}
              </button>;
            })}
            {label === "Ensaio" && <div className="operator-simulation-control">
              <button type="button" disabled={busyFor("simulation") || !ready} onClick={controlSimulation}>
                <FlaskConical size={16} aria-hidden="true" />{simulationActive ? "Terminar simulação" : "Iniciar simulação"}
              </button>
              <OperatorActionFeedback status={statusFor("simulation")} />
              {simulationActive && <small>{simulation.jobs} trabalhos de ensaio em curso</small>}
            </div>}
          </div>
        ))}
      </nav>
      <main id="operator-main" tabIndex={-1} className={`wearable-content${page === "Visão geral" ? " operator-overview-page lg-scope" : phase2 ? " operator-data-page operator-phase2-page lg-scope" : phase3 ? ` operator-data-page operator-phase3-page lg-scope${page === "Histórico" ? " operator-history-page" : ""}` : phase4 ? " operator-data-page operator-phase4-page lg-scope" : ""}`}>
        <div className="operator-page-heading lg-chrome">
          <div>
            <h1 ref={pageHeading} tabIndex={-1}>{page}</h1>
            <p>{section.description}</p>
          </div>
          <div className="operator-heading-actions">
          {page === "Visão geral" && state.lastSimulationReportId && <div className="operator-report-control">
            <button type="button" className="lg-button operator-report-button" disabled={busyFor("simulation-report")} onClick={downloadLastReport}>Descarregar último relatório Excel</button>
            <OperatorActionFeedback status={statusFor("simulation-report")} />
          </div>}
          {showSourceFilter && <div className="operator-mode" role="group" aria-label="Origem dos dados">
            <button type="button" aria-pressed={mode === "real"} onClick={() => changeMode("real")}><Radio size={16} aria-hidden="true" />Real</button>
            <button type="button" aria-pressed={mode === "simulated"} onClick={() => changeMode("simulated")}><FlaskConical size={16} aria-hidden="true" />Simulação</button>
            <button type="button" aria-pressed={mode === "both"} onClick={() => changeMode("both")}><Layers size={16} aria-hidden="true" />Ambos</button>
          </div>}
          </div>
        </div>
        {leadingEmergency && (() => {
          const work = sessionsById.get(leadingEmergency.sessionId);
          const technicianId = leadingEmergency.technicianId ?? work?.technicianId;
          const technician = techniciansById.get(technicianId);
          const site = leadingEmergency.site ?? work?.site;
          const source = incidentSource(leadingEmergency);
          return <div className="operator-emergency-notice lg-chrome" role="alert" aria-label="Emergência aberta">
            <Bell size={20} aria-hidden="true" />
            <div className="operator-emergency-notice-copy">
              <strong>{allOpenEmergencies.length === 1 ? "Emergência aberta" : `${allOpenEmergencies.length} emergências abertas`} · {leadingEmergency.kind === "manual_sos" ? "SOS manual" : leadingEmergency.fall_detected ? "Queda detetada" : "Alarme automático"}</strong>
              <span>{technician?.name ?? technicianId ?? leadingEmergency.deviceId ?? "Técnico não associado"} · {site ?? "Local de trabalho indisponível"} · <time className="lg-number" dateTime={leadingEmergency.createdAt}>{date(leadingEmergency.createdAt)}</time></span>
            </div>
            <SourceBadge source={source} />
            <button type="button" className="primary lg-button" onClick={() => {
              if (allOpenEmergencies.length === 1) openIncident(leadingEmergency);
              else { setTriage({ urgency: "all", device: "", status: "all", search: "" }); setIncidentToFocus(null); changeMode("both"); navigate("Incidentes"); }
            }}>{allOpenEmergencies.length === 1 ? "Abrir incidente" : "Ver incidentes"}</button>
          </div>;
        })()}
        {showSourceFilter && mode === "simulated" && !simulationActive && <p className="operator-notice"><FlaskConical size={17} aria-hidden="true" />Os valores e as ocorrências deste modo são simulados.</p>}
        {!isDronePage && simulationActive && <p className="operator-notice" role="status"><FlaskConical size={17} aria-hidden="true" />Simulação em curso · {simulation.jobs} trabalhos criados — valores e ocorrências do ensaio simulados</p>}
        {pendingAssignments.length > 0 &&
          <div className="operator-notice operator-assignment-notice">
            <p role="alert"><strong>Empate na atribuição de wearables.</strong>{" "}
              {pendingAssignments.length === 1 ? "Um trabalho aguarda confirmação." : `${pendingAssignments.length} trabalhos aguardam confirmação.`}</p>
            {(page !== "Trabalhos" || visibleAssignments.length < pendingAssignments.length) && <button type="button" onClick={() => {
              if (visibleAssignments.length < pendingAssignments.length) changeMode("both");
              navigate("Trabalhos");
            }}>Ver atribuições pendentes</button>}
          </div>}
        {!connected && ready && <p className="operator-notice" role="status">A mostrar os últimos dados recebidos. Podem estar desatualizados.</p>}
        {isDronePage ? <TelloMissionPanel drones={state.gpsDrones} connected={connected} incidents={state.alerts} telemetry={state.telemetry} technicians={state.technicians} sessions={state.sessions} /> : !ready && page !== "Visão geral" ? <p className="panel operator-empty" role="status">A aguardar os primeiros dados da central…</p> : <>
          {page === "Visão geral" && <OperatorOverview
            sourceFilter={mode}
            devices={devices} events={events} open={open} openOverdue={openOverdue}
             sessions={sessionsById} technicians={techniciansById} now={now} contactStatus={contactStatus}
             missingCount={missingCount} labels={labels} onNavigate={navigate} onSelectDevice={selectDevice} onOpenIncident={openIncident}
          />}
          {page === "Dispositivos" && <OperatorDevices
            devices={devices} mode={mode} contactMinutes={contactLimit}
            lastFor={lastFor} contactStatus={contactStatus} busyFor={busyFor} statusFor={statusFor} onAction={action}
            ttnDiagnostics={state.ttnDiagnostics} technicians={state.technicians} sessions={state.sessions} alerts={state.alerts} onDelete={deleteDevice}
          />}
          {page === "Monitorização" && <>
            <section className="panel wearable-panel lg-monitor-heading">
              <div className="operator-panel-heading">
                <div className="lg-monitor-heading-copy">
                  <div className="lg-monitor-title-line"><h2>Dados do wearable</h2>{current && <Origin source={current.source} />}</div>
                  {current && <MonitorDeviceIdentity key={`${current.id}:${current.devEui ?? ""}`} device={current} />}
                </div>
                {current && <label className="operator-device-select">Wearable
                  <CustomSelect value={current.id} onChange={(event) => setDeviceId(event.target.value)}>
                    {devices.map((device) => <option key={device.id} value={device.id}>{device.name} · {sourceLabel(device.source)}</option>)}
                  </CustomSelect>
                </label>}
              </div>
              {!current && <p className="operator-empty">Sem dispositivos registados neste modo.</p>}
            </section>
            {current && <>
              <div className="lg-monitor-grid">
                <section className="panel wearable-panel lg-monitor-reading" aria-labelledby="monitor-contact-title">
                  <h2 id="monitor-contact-title">Último contacto</h2>
                  <p className="lg-monitor-value">{contactStatus(current)}</p>
                  {lastFor(current.id) && <small className="lg-number">{date(lastFor(current.id))}</small>}
                </section>
                <section className="panel wearable-panel lg-monitor-reading" aria-labelledby="monitor-gps-title">
                  <h2 id="monitor-gps-title">Localização da última mensagem</h2>
                  <p className={`lg-monitor-value${monitorPosition.valid ? " operator-identifier" : ""}`}>{monitorPosition.valid ? monitorPosition.coordinates : monitorPosition.fix}</p>
                  {monitorPosition.valid && <small>{monitorPosition.fix}</small>}
                  {latestEvent?.received_at && <small>Recebida em {date(latestEvent.received_at)}{monitorPosition.age != null && <> · idade do fix: {duration(monitorPosition.age)}</>}</small>}
                </section>
                <section className="panel wearable-panel lg-monitor-reading" aria-labelledby="monitor-heart-title">
                  <h2 id="monitor-heart-title">Frequência cardíaca</h2>
                  <p className="lg-monitor-value lg-number">{monitorHeartRate.label}</p>
                  {monitorHeartRate.note && <small>{monitorHeartRate.note}</small>}
                </section>
              </div>
              <section className="panel wearable-panel lg-monitor-events" aria-labelledby="monitor-events-title">
                <h2 id="monitor-events-title">Eventos recebidos</h2>
                <RecordWindowControls value={monitorWindow} onChange={(update) => { setMonitorWindow(update); setMonitorPage(1); }} paginated
                  counts={[`${monitorEvents.items.length} de ${monitorEvents.total} eventos no intervalo`]} />
                {monitorEvents.items.map((event) => <div className="wearable-row" key={event.id}><EventDetails event={event} operational now={now} /></div>)}
                {!monitorEvents.total && <p className="operator-empty">{currentEvents.length ? "Sem eventos neste intervalo." : "A aguardar mensagens deste wearable."}</p>}
                <RecordPagination value={monitorEvents} onChange={setMonitorPage} label="eventos recebidos" />
              </section>
            </>}
          </>}
          {page === "Trabalhos" && <div className="operator-work-sections">
            <section className="operator-work-operation" aria-labelledby="work-operation-title">
              <div className="operator-work-heading"><h2 id="work-operation-title">Acompanhamento operacional</h2><p>Trabalhos em curso e associações de wearable por confirmar.</p></div>
              {visibleAssignments.length > 0 && <WearableAssignmentPanel sessions={visibleAssignments} headingLevel={3}
                technicians={techniciansById} devices={devicesById} tasks={state.tasks} busyFor={busyFor} statusFor={statusFor}
                onAssign={(workId, deviceId) => action(`work/${workId}/assign-wearable`, { deviceId })} />}
              <WearableWorkPanel scope={mode} sessions={modeSessions} technicians={techniciansById} devices={devicesById} tasks={state.tasks} now={now} headingLevel={3} />
            </section>
            <section className="operator-work-administration" aria-labelledby="work-administration-title" tabIndex={0}>
              <div className="operator-work-heading"><h2 id="work-administration-title">Configuração</h2><p>Catálogo de tipos de trabalho disponíveis para os técnicos.</p></div>
              <TaskCatalog tasks={state.tasks} busy={busyFor("tasks")} status={statusFor("tasks")} onAdd={(name) => action("tasks", { name })} headingLevel={3} />
            </section>
          </div>}
          {isTechniciansPage && <OperatorTechnicians technicians={state.technicians} sessions={state.sessions} alerts={state.alerts} onDeleted={applySnapshot} />}
          {page === "Incidentes" && <>
            <section className="panel wearable-panel operator-triage" aria-labelledby="incident-triage-title">
              <div className="operator-panel-heading">
                <div><h2 id="incident-triage-title">Triagem de incidentes</h2><p>Filtra as ocorrências abertas sem alterar o histórico.</p></div>
              </div>
              <label className="operator-triage-search">Pesquisar emergências
                <input type="search" value={triage.search} onChange={(event) => setTriage((current) => ({ ...current, search: event.target.value }))}
                  placeholder="Técnico, wearable, tipo de alerta ou localização" aria-label="Pesquisar emergências por técnico, wearable, alerta ou localização" />
              </label>
              <div className="operator-triage-fields">
                <label>Urgência
                  <CustomSelect value={triage.urgency} onChange={(event) => setTriage((current) => ({ ...current, urgency: event.target.value }))}>
                    <option value="all">Todas</option>
                    <option value="emergency">Imediata · emergências</option>
                    <option value="overdue">Acompanhar · atrasos</option>
                  </CustomSelect>
                </label>
                <label>Origem
                  <CustomSelect value={mode} onChange={(event) => changeMode(event.target.value)}>
                    <option value="both">Real e simulação</option>
                    <option value="real">Real</option>
                    <option value="simulated">Simulação</option>
                  </CustomSelect>
                </label>
                <label>Dispositivo
                  <CustomSelect value={triage.device} onChange={(event) => setTriage((current) => ({ ...current, device: event.target.value }))}>
                    <option value="">Todos</option>
                    {incidentDeviceOptions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </CustomSelect>
                </label>
                <label>Estado
                  <CustomSelect value={triage.status} onChange={(event) => setTriage((current) => ({ ...current, status: event.target.value }))}>
                    <option value="all">Todos</option>
                    <option value="unacknowledged">Por assumir</option>
                    <option value="acknowledged">Em acompanhamento</option>
                  </CustomSelect>
                </label>
              </div>
              <div className="operator-triage-footer">
                <p role="status">{filteredQueue.length} de {allOpenEmergencies.length + allOpenOverdue.length} ocorrências abertas</p>
                {(mode !== "both" || triage.urgency !== "all" || triage.device || triage.status !== "all" || triage.search) &&
                  <button type="button" onClick={() => { changeMode("both"); setTriage({ urgency: "all", device: "", status: "all", search: "" }); }}>Limpar filtros</button>}
              </div>
            </section>
            <section className="panel wearable-panel lg-incident-group">
              <h2>Emergências abertas</h2>
              {filteredOpen.some((alert) => alert.acknowledged) && <div className="operator-emergency-priority"><h3>Em acompanhamento</h3>{filteredOpen.filter((alert) => alert.acknowledged).map(renderIncident)}</div>}
              {filteredOpen.some((alert) => !alert.acknowledged) && <div className="operator-emergency-priority"><h3>Por assumir</h3>{filteredOpen.filter((alert) => !alert.acknowledged).map(renderIncident)}</div>}
              {!filteredOpen.length && <p className="operator-empty">Nenhuma emergência aberta corresponde aos filtros.</p>}
            </section>
            <section className="panel wearable-panel lg-incident-group">
              <h2>Alertas de atraso</h2>
              {filteredOverdue.map(renderIncident)}
              {!filteredOverdue.length && <p className="operator-empty">Nenhum alerta de atraso aberto corresponde aos filtros.</p>}
            </section>
            {mode !== "simulated" && <section className="panel wearable-panel">
              <details className="operator-details operator-contact">
                <summary>Como são tratados os alertas?</summary>
                <p>A deteção de queda e alteração cardíaca é experimental e não fornece um diagnóstico médico.</p>
                <p>A central envia o comando RESET_NORMAL através da TTN. O estado do pedido é atualizado quando o wearable confirma que regressou ao estado normal.</p>
              </details>
            </section>}
          </>}
          {page === "Histórico" && <>
            <section className="panel wearable-panel" aria-label="Filtrar histórico">
              <h2>Filtrar histórico</h2>
              <RecordWindowControls value={historyWindow} onChange={changeHistoryWindow} paginated
                counts={[`${historyEvents.items.length} de ${historyEvents.total} ocorrências`, `${historyIncidents.items.length} de ${historyIncidents.total} incidentes`, `${historyWorks.items.length} de ${historyWorks.total} trabalhos`]} />
            </section>
            <section className="panel wearable-panel">
              <h2>Ocorrências recebidas</h2>
              <p>As suspeitas canceladas ficam registadas apenas no histórico.</p>
              {historyEvents.items.map((event) => <div className="wearable-row operator-history-event" key={event.id}><div className="wearable-card-heading"><strong>{devicesById.get(event.deviceId)?.name ?? event.deviceId}</strong><SourceBadge source={event.source} /></div><EventDetails event={event} /></div>)}
              {!historyEvents.total && <p className="operator-empty">{inspectedEvents.length ? "Sem ocorrências neste intervalo." : "Sem ocorrências para apresentar neste modo."}</p>}
              {historyPagination("events", historyEvents, "ocorrências")}
            </section>
            <section className="panel wearable-panel operator-history-incidents">
              <h2>Incidentes encerrados</h2>
              {historyIncidents.items.map(renderIncident)}
              {!historyIncidents.total && <p className="operator-empty">{closedIncidents.length ? "Sem incidentes encerrados neste intervalo." : "Sem incidentes encerrados neste modo."}</p>}
              {historyPagination("incidents", historyIncidents, "incidentes encerrados")}
            </section>
            <WearableWorkPanel sessions={historyWorks.items} technicians={techniciansById} devices={devicesById} tasks={state.tasks} now={now} ended
              footer={historyPagination("works", historyWorks, "trabalhos terminados")} />
          </>}
          {isSimulatorPage && simulationActive && <Simulator key={simulation.id} devices={simulationDevices} onAction={action} busyFor={busyFor} statusFor={statusFor} simulation={simulation} onStop={controlSimulation} />}
        </>}
      </main>
    </div>
  </div>;
}
