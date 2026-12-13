import { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, date } from "../services/client.js";
import { distanceKm, evaluateFlightWeather, fetchLocalWeather } from "./dispatchReadiness.js";
import { CustomSelect } from "../components/CustomSelect.jsx";
import { initialManualDronePosition, manualDroneGpsView, reduceManualDronePosition } from "./manualDronePosition.js";
import {
  createTelloController, initialTelloState, telloAvailability, telloCommands,
  telloGpsView, telloShortcut, telloTelemetryView,
  isRecoveryAction, telloVideoState,
} from "./telloControl.js";

const controlGroups = [
  { label: "Voo e Segurança", layout: "flight", actions: ["takeoff", "land", "stop"] },
  { label: "Deslocação", layout: "dpad", step: true, actions: ["forward", "left", "right", "back"] },
  { label: "Altitude", layout: "vertical", step: true, rotation: true, actions: ["up", "down", "ccw_45", "cw_45"] },
];
const controlLabels = { forward: "↑ Frente", left: "← Esquerda", right: "Direita →", back: "↓ Trás", up: "↑ Subir", down: "↓ Descer" };
function incidentTime(value) {
  const at = new Date(value);
  return value && Number.isFinite(at.getTime()) ? at.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }) : "Hora indisponível";
}
const stepCommands = new Set(["forward", "back", "left", "right", "up", "down"]);
function commandDescription(action, step) {
  const label = telloCommands.find(([key]) => key === action)?.[1];
  return label && stepCommands.has(action) ? `${label} ${step} cm` : label;
}
const openDialogSelector = 'dialog[open], [role="dialog"]:not([hidden]):not([aria-hidden="true"]), [role="alertdialog"]:not([hidden]):not([aria-hidden="true"])';

export function TelloSafetyStatus({ status, mode = "all" }) {
  const command = status?.lastCommand;
  const uncertain = status?.uncertain || command?.state === "uncertain" && !command?.resolvedAt;
  const uncertainAction = status?.uncertainCommand?.action ?? (command?.state === "uncertain" ? command.action : "comando físico anterior");
  const physicalEvidence = status?.uncertainCommand?.physicalEvidence ?? command?.physicalEvidence;
  return <>
    {mode !== "diagnostics" && uncertain && <p className="drone-notice orange" role="alert">Resultado incerto (uncertain) de {uncertainAction}. Usa Testar ligação antes de novos movimentos. Parar movimento e Aterrar continuam disponíveis para recuperação.</p>}
    {mode !== "diagnostics" && uncertain && physicalEvidence && <p className="drone-notice orange">Telemetria recente após {uncertainAction}: altura {physicalEvidence.h == null ? "indisponível" : `${physicalEvidence.h} cm`}, ToF {physicalEvidence.tof == null ? "indisponível" : `${physicalEvidence.tof} cm`}. Estes valores sugerem uma alteração física, mas não confirmam o ACK nem removem a quarentena.</p>}
    {mode !== "alerts" && <p className="drone-notice" role="status">Keepalive supervisionado: {status?.keepalive?.active ? "ativo" : "suspenso"}. {status?.keepalive?.reason ?? "A aguardar estado do gateway."} · Último envio: {date(status?.keepalive?.lastSentAt)}.</p>}
    {mode !== "alerts" && command?.action && <p className="drone-notice">Último comando: {command.action} — {command.state}.{command.resolvedAt ? " Diagnóstico posterior confirmado." : ""} O ACK não confirma o estado físico do voo.</p>}
  </>;
}

export function TelloTelemetry({ status, elapsedMs = 0, fresh = false }) {
  const telemetry = telloTelemetryView(status, elapsedMs, fresh);
  const age = value => value === null ? "sem leitura" : `${Math.floor(value / 1000)} s`;
  const state = status?.telemetry;
  return <dl className="tello-gateway-values">
    <div><dt>Gateway</dt><dd className={status?.host ? "operator-identifier" : undefined}>{status?.enabled === false ? "Desativado no backend" : status?.configured ? status.host : "Não configurado"}</dd></div>
    <div><dt>Handshake SDK (command)</dt><dd>{status?.sdkConfirmedAt ? `Último ok: ${date(status.sdkConfirmedAt)}` : "Ainda não confirmado"}{status?.sdkConfirmedAt && (!fresh || !status?.sdkConnected) ? " — ligação não confirmada atualmente" : ""}</dd></div>
    <div><dt>Bateria Tello{status?.batteryPercent != null && !telemetry.batteryFresh ? " (última leitura)" : ""}</dt><dd>{status?.batteryPercent == null ? "Não disponível" : `${status.batteryPercent}%`}<br /><small>Idade: {age(telemetry.batteryAgeMs)}{telemetry.batteryAgeMs === null ? "" : telemetry.batteryFresh ? " — recente" : " — sem leitura recente"}</small></dd></div>
    <div><dt>Estado UDP 8890</dt><dd>{telemetry.stateFresh ? "Telemetria recente" : status?.stateListening ? "A aguardar telemetria recente" : "Recetor indisponível"}<br /><small>{status?.statePackets ?? 0} pacotes válidos · idade: {age(telemetry.stateAgeMs)}</small></dd></div>
    <div><dt>Altitude Tello (relativa)</dt><dd>{state?.h == null ? "Não disponível" : `${(state.h / 100).toFixed(2)} m${telemetry.stateFresh ? "" : " - última leitura"}`}<br /><small>O estado de voo permanece por confirmar.{telemetry.stateFresh && status?.flightState === "likely_airborne" ? " Telemetria sugere voo." : telemetry.stateFresh && status?.flightState === "likely_grounded" ? " Telemetria sugere solo." : ""}</small></dd></div>
    <div><dt>ToF / tempo dos motores / temperatura</dt><dd>{state?.tof == null ? "—" : `${(state.tof / 100).toFixed(2)} m`} / {state?.time == null ? "—" : `${state.time} s`} / {state?.temp != null ? `${state.temp} °C` : state?.templ != null && state?.temph != null ? `${state.templ}–${state.temph} °C` : "—"}{state && !telemetry.stateFresh ? " — últimas leituras" : ""}</dd></div>
    <div><dt>Última resposta</dt><dd>{date(status?.lastSeen)}</dd></div>
  </dl>;
}

export function TelloOperationalAlerts({ view, availability, videoStatus }) {
  const status = view.status;
  const errors = [...new Set([view.error || status?.lastError, videoStatus?.lastError && `Vídeo: ${videoStatus.lastError}`].filter(Boolean))];
  return <div className="tello-alert-banner" aria-label="Avisos operacionais">
    {errors.map(error => <p key={error} className="operator-field-error" role="alert">{error}</p>)}
    {!errors.length && !availability.fresh && <p className="drone-notice orange" role="status">{view.phase === "loading" ? "A consultar o gateway." : "Estado do gateway desatualizado ou indisponível. Os últimos dados podem estar desatualizados."} Os movimentos ficam bloqueados; Parar movimento e Aterrar permanecem disponíveis se o voo estiver ativo na configuração.</p>}
    {status?.enabled === false && <p className="drone-notice orange">{status.disabledReason || "Gateway Tello desativado no backend (TELLO_ENABLED=false)."}</p>}
    {!errors.length && availability.fresh && status?.enabled !== false && !availability.connected && <p className="drone-notice orange">Testa a ligação antes de comandar.</p>}
    {availability.fresh && !status?.flightEnabled && <p className="drone-notice">Os comandos físicos estão bloqueados na configuração do gateway deste PC.</p>}
    <TelloSafetyStatus status={status} mode="alerts" />
  </div>;
}

export function TelloQuickReadings({ status, elapsedMs, fresh, gps }) {
  const telemetry = telloTelemetryView(status, elapsedMs, fresh);
  return <dl className="tello-quick-readings">
    <div><dt>Bateria</dt><dd>{status?.batteryPercent == null ? "Sem leitura" : `${status.batteryPercent}%${telemetry.batteryFresh ? "" : " · última leitura"}`}</dd></div>
    <div><dt>Altitude</dt><dd>{status?.telemetry?.h == null ? "Sem leitura" : `${(status.telemetry.h / 100).toFixed(2)} m${telemetry.stateFresh ? "" : " · última leitura"}`}</dd></div>
    <div><dt>{gps.manual ? "Posição" : "GPS ESP32"}</dt><dd className={gps.manual ? "tello-gps-manual" : undefined}>{gps.manual ? "GPS manual" : gps.position ? gps.fresh ? "Atual" : "Desatualizado" : "Sem posição válida"}</dd></div>
  </dl>;
}

function MissionMap({ drone, fresh, manual, target, selecting, onSelectPosition, onCancelSelection, instructionId }) {
  const element = useRef(null), instance = useRef(null), layer = useRef(null);
  const [tileError, setTileError] = useState(false);
  const points = useMemo(() => [
    drone && { label: manual ? "GPS manual — posição definida pelo operador" : fresh ? "GPS recente do ESP32" : "Última posição do ESP32 — desatualizada", point: [drone.latitude, drone.longitude], color: fresh ? "var(--lg-map-confirmed)" : "var(--lg-map-warning)", stale: !fresh },
    target && { label: `Destino ${target.label}`, point: [target.latitude, target.longitude], color: "var(--lg-emergency)", destination: true },
  ].filter(Boolean), [drone?.latitude, drone?.longitude, fresh, manual, target?.latitude, target?.longitude, target?.label]);
  useEffect(() => {
    if (!element.current) return undefined;
    const map = L.map(element.current, { scrollWheelZoom: false }).setView([39.6, -8], 6);
    instance.current = map;
    setTileError(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).on("tileerror", () => setTileError(true)).addTo(map);
    layer.current = L.layerGroup().addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(element.current);
    return () => { observer.disconnect(); map.remove(); instance.current = null; layer.current = null; };
  }, []);
  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    if (!points.length) return;
    for (const item of points) L.circleMarker(item.point, {
      radius: item.destination ? 10 : 9, color: item.color, fillColor: item.color, fillOpacity: 1, weight: 3, dashArray: item.stale ? "4 4" : undefined,
    }).bindTooltip(item.label).addTo(layer.current);
    if (points.length === 1) instance.current?.setView(points[0].point, 16, { animate: false });
    else instance.current?.fitBounds(L.latLngBounds(points.map((item) => item.point)), { padding: [30, 30], maxZoom: 17, animate: false });
  }, [points]);
  useEffect(() => {
    const map = instance.current;
    if (!map || !selecting) return undefined;
    const select = event => {
      const point = event.latlng.wrap();
      onSelectPosition({ latitude: point.lat, longitude: point.lng });
    };
    map.on("click", select);
    return () => map.off("click", select);
  }, [selecting, onSelectPosition]);
  useEffect(() => { if (selecting) element.current?.focus(); }, [selecting]);
  return <>
    <div ref={element} className="drone-map-canvas tello-mission-map" data-selecting={selecting || undefined} tabIndex={0} role="region" aria-label="Mapa da missão do Tello" aria-describedby={selecting ? instructionId : undefined}
      onKeyDown={event => {
        if (!selecting || event.target !== event.currentTarget) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancelSelection(); }
        if (event.key === "Enter") {
          event.preventDefault(); event.stopPropagation();
          const center = instance.current?.getCenter().wrap();
          if (center) onSelectPosition({ latitude: center.lat, longitude: center.lng });
        }
      }} />
    {tileError && <p className="tello-map-tile-error" role="status">Mapa indisponível; as coordenadas continuam visíveis.</p>}
  </>;
}

export function TelloMapPanel({ gps, target, onStartSelection, onCancelSelection, onClearPosition, onSelectPosition }) {
  const titleId = useId(), instructionId = useId(), positionButton = useRef(null);
  return <section className="tello-map-panel" aria-labelledby={titleId}>
    <div className="tello-media-heading"><h2 id={titleId}>Mapa · GPS ESP32</h2>
      <span className={`badge ${gps.fresh ? "good" : "work-badge-warning"}`} role="status">{gps.manual ? "GPS manual" : gps.position ? gps.fresh ? "GPS atual" : "Última posição conhecida — desatualizado" : "Sem posição válida"}</span>
    </div>
    <div className="tello-map-body"><MissionMap drone={gps.position} fresh={gps.fresh} manual={gps.manual} target={target} selecting={gps.selecting}
      onSelectPosition={onSelectPosition} onCancelSelection={onCancelSelection} instructionId={instructionId} />
      {gps.selecting && <p id={instructionId} className="tello-map-instruction" role="status">Clica no mapa para definir a posição manual do drone ou prime Enter para marcar o centro. Escape cancela.</p>}
      {gps.manual && !gps.selecting && <p className="tello-map-instruction">Posição manual desta sessão. Não confirma o estado físico de voo.</p>}
    </div>
    <div className="tello-map-footer">
      <div className="tello-map-position-row">
        {gps.position ? <span className="operator-identifier">{gps.position.latitude.toFixed(6)}, {gps.position.longitude.toFixed(6)}</span> : <span className="tello-map-no-position">Sem coordenadas do ESP32.</span>}
        {!gps.fresh && <div className="tello-map-position-actions">
          <button ref={positionButton} type="button" onClick={gps.selecting ? onCancelSelection : onStartSelection}>{gps.selecting ? "Cancelar" : gps.manual ? "Alterar posição" : "Definir posição"}</button>
          {gps.manual && !gps.selecting && <button type="button" onClick={() => { onClearPosition(); positionButton.current?.focus(); }}>Limpar</button>}
        </div>}
      </div>
    </div>
  </section>;
}

export function TelloDroneDistance({ gps, target }) {
  const distance = distanceKm(gps.position, target);
  return distance == null ? "Indisponível — GPS do drone não confirmado" :
    `cerca de ${distance.toFixed(1)} km em linha reta${gps.manual ? " · GPS manual" : gps.fresh ? "" : " · última posição conhecida, GPS desatualizado"}`;
}

export function TelloMissionPanel({ drones = [], connected = false, incidents = [], telemetry = [], technicians = [], sessions = [] }) {
  const [view, setView] = useState(initialTelloState);
  const [manualPosition, dispatchManualPosition] = useReducer(reduceManualDronePosition, initialManualDronePosition);
  const [weatherState, setWeatherState] = useState({ status: "unavailable", incidentId: null, weather: null, error: null });
  const [confirmation, setConfirmation] = useState(null), [routerConfirmation, setRouterConfirmation] = useState(false),
    [videoStatus, setVideoStatus] = useState(null), [videoBusy, setVideoBusy] = useState(false),
    [videoError, setVideoError] = useState(false), [videoKey, setVideoKey] = useState(() => Date.now()), [, setTick] = useState(0);
  const videoImage = useRef(null);
  const requests = useRef(null), consoleRef = useRef(null), dialog = useRef(null), routerDialog = useRef(null), cancelButton = useRef(null);
  const origin = useRef(null), confirmationLock = useRef(null), gpsClock = useRef({ serverTime: null, start: 0 });
  const titleId = useId(), descriptionId = useId(), keyboardId = useId();
  const recoveryConfirm = useRef(null);
  const gpsDrone = drones[0];
  const liveIncidents = incidents.filter(incident => !incident.resolvedAt && ["manual_sos", "automatic_alarm"].includes(incident.kind));
  const dispatchIncidents = liveIncidents;
  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const incidentType = incident => incident.kind === "manual_sos" ? "SOS manual" : incident.fall_detected && incident.cardiac_change_detected ? "Queda e anomalia cardíaca" : incident.fall_detected ? "Queda detetada" : incident.cardiac_change_detected ? "Anomalia cardíaca" : "Alarme automático";
  const technicianNameFor = incident => {
    const session = sessions.find(item => item.id === incident?.sessionId);
    return incident?.technicianName ?? technicians.find(item => item.id === (incident?.technicianId ?? session?.technicianId))?.name ?? "Técnico não atribuído";
  };
  const localityFor = incident => incident?.site ?? sessions.find(item => item.id === incident?.sessionId)?.site ?? incident?.location?.zone ?? null;
  const selectedIncident = dispatchIncidents.find(incident => incident.id === selectedIncidentId) ?? dispatchIncidents[0] ?? null;
  const technicianName = technicianNameFor(selectedIncident);
  const targetLocation = selectedIncident?.location;
  const hasTargetLocation = Number.isFinite(targetLocation?.latitude) && Number.isFinite(targetLocation?.longitude);
  const eventReading = telemetry.find(event => event.deviceId === selectedIncident?.deviceId && event.event_id === selectedIncident?.eventId) ??
    [...telemetry].reverse().find(event => event.deviceId === selectedIncident?.deviceId);
  const weather = weatherState.incidentId === selectedIncident?.id ? weatherState.weather : null;
  const weatherAssessment = evaluateFlightWeather(weather);
  const weatherBadgeLabel = weatherState.status === "loading" ? "A consultar meteorologia…" :
    weatherState.status === "refreshing" ? "A atualizar meteorologia…" :
      weatherState.status === "error" && !weather ? "Meteorologia indisponível" : weatherAssessment.label;
  useEffect(() => {
    let active = true, inFlight = false;
    let controller;
    const incidentId = selectedIncident?.id;
    if (!selectedIncident || !hasTargetLocation) {
      setWeatherState({ status: "unavailable", incidentId, weather: null, error: null });
      return undefined;
    }
    setWeatherState({ status: "loading", incidentId, weather: null, error: null });
    const refresh = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      controller = new AbortController();
      setWeatherState(current => ({ ...current, incidentId, status: current.incidentId === incidentId && current.weather ? "refreshing" : "loading", error: null }));
      try {
        const next = await fetchLocalWeather(targetLocation, { signal: controller.signal });
        if (active) setWeatherState({ status: "ready", incidentId, weather: next, error: null });
      } catch (error) {
        if (active && error.name !== "AbortError") setWeatherState(current => ({
          status: "error", incidentId, weather: current.incidentId === incidentId ? current.weather : null, error: error.message,
        }));
      } finally { inFlight = false; }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 10 * 60 * 1000);
    return () => { active = false; clearInterval(timer); controller?.abort(); };
  }, [selectedIncident?.id, targetLocation?.latitude, targetLocation?.longitude, hasTargetLocation]);
  useEffect(() => {
    const controller = createTelloController({ request: api, onChange: setView });
    requests.current = controller;
    void controller.refresh();
    return () => { controller.dispose(); requests.current = null; };
  }, []);
  useEffect(() => {
    let active = true, inFlight = false;
    const refreshVideo = async () => {
      if (inFlight) return;
      inFlight = true;
      try { const next = await api("tello/video/status"); if (active) setVideoStatus(next); }
      catch { if (active) setVideoStatus(null); }
      finally { inFlight = false; }
    };
    void refreshVideo();
    const timer = setInterval(() => { void refreshVideo(); }, 3000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  useEffect(() => {
    gpsClock.current = { serverTime: gpsDrone?.serverTime, start: performance.now() };
    setTick((value) => value + 1);
  }, [gpsDrone?.serverTime]);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  // The local tick expires GPS and gateway status even when no new snapshot arrives.
  const elapsed = gpsClock.current.serverTime === gpsDrone?.serverTime ? Math.max(0, performance.now() - gpsClock.current.start) : 0;
  const hardwareGps = telloGpsView(gpsDrone, elapsed, connected);
  const gps = manualDroneGpsView(hardwareGps, manualPosition);
  useEffect(() => {
    if (hardwareGps.fresh) dispatchManualPosition({ type: "hardware-fix" });
  }, [hardwareGps.fresh]);
  const availability = telloAvailability(view);
  const pending = Boolean(view.pending);
  const status = view.status;
  const commandLabel = commandDescription(confirmation, status?.movementStepCm ?? 30);
  const recoveryConfirmation = isRecoveryAction(confirmation);

  useEffect(() => {
    if (isRecoveryAction(confirmation)) recoveryConfirm.current?.focus();
    else if (confirmation && !dialog.current.open) { dialog.current.showModal(); cancelButton.current?.focus(); }
  }, [confirmation]);
  useEffect(() => {
    if (routerConfirmation && !routerDialog.current.open) routerDialog.current.showModal();
  }, [routerConfirmation]);
  useEffect(() => {
    if (confirmation || !origin.current) return;
    const trigger = origin.current;
    origin.current = null;
    if (trigger.isConnected && !trigger.disabled) trigger.focus();
    else consoleRef.current?.focus();
  }, [confirmation]);

  function openCommand(action, trigger) {
    const available = requests.current && telloAvailability(requests.current.getSnapshot());
    if (confirmationLock.current || document.querySelector(openDialogSelector) ||
        !available || !(isRecoveryAction(action) ? available.recoveryEnabled : available.enabled)) return;
    confirmationLock.current = action;
    origin.current = trigger;
    requests.current.clearFeedback();
    setConfirmation(action);
  }
  function closeConfirmation() {
    if (isRecoveryAction(confirmationLock.current)) restoreFocus();
    else dialog.current.close();
  }
  function restoreFocus() {
    confirmationLock.current = null;
    setConfirmation(null);
  }
  async function confirmCommand() {
    const action = confirmationLock.current;
    if (!action) return;
    // Close before waiting for UDP: the console's recovery controls must stay reachable.
    if (isRecoveryAction(action)) restoreFocus();
    else dialog.current?.close();
    await requests.current?.execute(action);
  }
  async function videoAction(action) {
    if (videoBusy) return;
    setVideoBusy(true);
    videoImage.current?.removeAttribute("src");
    if (action === "start") setVideoKey(Date.now());
    setVideoError(false);
    try { setVideoStatus(await api(`tello/video/${action}`, {})); }
    catch (requestError) { setView(current => ({ ...current, error: requestError.message })); }
    finally { setVideoBusy(false); }
  }
  async function configureRouter() {
    setRouterConfirmation(false); routerDialog.current?.close();
    try { const next = await api("tello/router", {}); setView(current => ({ ...current, status: next, error: null })); }
    catch (requestError) { setView(current => ({ ...current, error: requestError.message })); }
  }
  async function discoverTello() {
    try { const next = await api("tello/discover", {}); setView(current => ({ ...current, status: next, error: null })); }
    catch (requestError) { setView(current => ({ ...current, error: requestError.message })); }
  }
  function keyDown(event) {
    const action = telloShortcut(event, {
      inConsole: event.currentTarget.contains(event.target), enabled: availability.enabled,
      recoveryEnabled: availability.recoveryEnabled,
      busy: pending || Boolean(confirmationLock.current),
      modalOpen: Boolean(document.querySelector(openDialogSelector)),
    });
    if (!action) return;
    event.preventDefault();
    if (isRecoveryAction(action)) openCommand(action, consoleRef.current.querySelector(`[data-tello-action="${action}"]`));
    else void requests.current?.execute(action);
  }
  const badgeLabel = status?.enabled === false ? "Gateway desativado" : !availability.fresh ? (view.phase === "loading" ? "A consultar gateway" : "Estado desatualizado") :
    availability.connected ? "Tello disponível" : "Tello não confirmado";
  const error = view.error || status?.lastError;
  const videoLabel = telloVideoState(videoStatus, availability.connected, videoError);
  const telemetryElapsed = view.updatedAt === null ? 0 : Math.max(0, Date.now() - view.updatedAt);

  return <section ref={consoleRef} className="panel tello-mission-panel" aria-label="Consola manual do Tello" tabIndex={0} aria-describedby={keyboardId} onKeyDown={keyDown}>
    <div className="tello-status-bar">
      <div className="tello-connection"><span role="status" className={`badge ${availability.connected ? "good" : "work-badge-warning"}`}>{badgeLabel}</span>
        <button className="tello-connection-action" type="button" disabled={pending || Boolean(confirmation)} onClick={() => { void requests.current?.execute("probe"); }}>{view.pending === "probe" ? "A testar ligação…" : "Testar ligação"}</button>
      </div>
      <TelloQuickReadings status={status} elapsedMs={telemetryElapsed} fresh={availability.fresh} gps={gps} />
    </div>
    <TelloOperationalAlerts view={view} availability={availability} videoStatus={videoStatus} />
    <section className="tello-dispatch-panel" aria-labelledby="tello-dispatch-title">
      <div className="tello-dispatch-heading"><h2 id="tello-dispatch-title">Destino</h2>
        {selectedIncident && <span className={`badge tello-weather-badge ${weatherAssessment.status}`} role="status">{weatherBadgeLabel}</span>}
      </div>
      {dispatchIncidents.length ? <>
        <CustomSelect searchable searchLabel="Pesquisar técnico, alerta ou localidade" searchPlaceholder="Técnico, alerta ou localidade"
          className="tello-dispatch-select" id="tello-dispatch-target" label="Emergência ativa"
          aria-label="Selecionar incidente de destino" value={selectedIncident?.id ?? ""} onChange={event => setSelectedIncidentId(event.target.value)}>
            {dispatchIncidents.map(incident => <option key={incident.id} value={incident.id}>
              {technicianNameFor(incident)} · {incidentType(incident)} · {localityFor(incident) ?? "Local indisponível"} · {incidentTime(incident.createdAt)}
            </option>)}
        </CustomSelect>
        {selectedIncident ? <details key={selectedIncident.id} className="tello-preflight"><summary>Avaliação pré-voo · Detalhes do destino e meteorologia</summary><div className="tello-dispatch-grid">
          <div className="tello-dispatch-details"><h4>{incidentType(selectedIncident)} · #{selectedIncident.eventId ?? "—"}</h4>
            <p>{selectedIncident.description ?? (selectedIncident.kind === "manual_sos" ? "Pedido de ajuda manual recebido do wearable." : "Alerta automático recebido do wearable.")}</p>
            <dl className="tello-dispatch-values">
              <div><dt>Recebido</dt><dd>{date(selectedIncident.createdAt)}</dd></div>
              <div><dt>Técnico responsável</dt><dd>{technicianName}</dd></div>
              <div><dt>Dados vitais</dt><dd>{eventReading?.bpm_valid === false ? "Sem leitura cardíaca válida" : eventReading?.bpm_mean != null ? `${eventReading.bpm_mean} BPM${eventReading.bpm_reference != null ? ` · referência ${eventReading.bpm_reference}` : ""}` : "Sem leitura cardíaca disponível"}</dd></div>
              <div><dt>Movimento</dt><dd>{selectedIncident.fall_detected ? "Queda sinalizada" : "Sem queda sinalizada"}</dd></div>
              <div><dt>Localização</dt><dd>{hasTargetLocation ? <><span className="operator-identifier">{targetLocation.latitude.toFixed(6)}, {targetLocation.longitude.toFixed(6)}</span>{localityFor(selectedIncident) ? ` · ${localityFor(selectedIncident)}` : ""}</> : localityFor(selectedIncident) ?? "GPS indisponível para este incidente"}</dd></div>
              <div><dt>Distância ao drone</dt><dd><TelloDroneDistance gps={gps} target={targetLocation} /></dd></div>
            </dl>
          </div>
          <div className="tello-weather-panel"><div className="tello-weather-title"><h4>Meteorologia no destino</h4><span className="tello-weather-source">{weather ? `Open-Meteo · consultado ${date(weather.observedAt)}` : "Open-Meteo"}</span></div>
            {weather ? <dl className="tello-dispatch-values tello-weather-values">
              <div><dt>Condição</dt><dd>{weather.description}</dd></div><div><dt>Temperatura</dt><dd>{weather.temperatureC} °C</dd></div>
              <div><dt>Vento / rajadas</dt><dd>{weather.windKmh} / {weather.gustKmh} km/h</dd></div>
              <div><dt>Precipitação</dt><dd>{weather.precipitationMm} mm · humidade {weather.humidityPct}%</dd></div>
              <div><dt>Visibilidade</dt><dd>{weather.visibilityM >= 1000 ? `${(weather.visibilityM / 1000).toFixed(1)} km` : `${weather.visibilityM} m`}</dd></div>
            </dl> : <p>{weatherState.status === "loading" ? "A consultar as condições atuais para as coordenadas do incidente…" :
              weatherState.status === "error" ? `Não foi possível obter a meteorologia: ${weatherState.error}` :
                hasTargetLocation ? "A aguardar dados meteorológicos." : "Não há coordenadas GPS válidas para consultar a meteorologia."}</p>}
            {weather && <p className={`tello-weather-warning ${weatherAssessment.status}`} role={weatherAssessment.status === "go" ? "status" : "alert"}>{weatherAssessment.reasons.join(" ")}</p>}
            {weather && <p className="tello-weather-disclaimer">Dados atuais estimados por modelo meteorológico para a célula mais próxima. A avaliação usa limites de triagem configurados; confirma as condições e os limites operacionais do drone antes de voar.</p>}
            {weatherState.status === "error" && weather && <p className="tello-weather-warning caution" role="alert">Falhou a atualização; a informação apresentada pode estar desatualizada. {weatherState.error}</p>}
            {!weather && weatherState.status === "error" && <p className="tello-weather-warning unknown" role="alert">A decisão pré-voo não pode ser avaliada sem dados meteorológicos atuais.</p>}
          </div>
        </div></details> : null}
      </> : <p>Não há emergências ativas na central para selecionar.</p>}
    </section>
    <div className="tello-mission-grid">
      <section className="tello-video-panel" aria-labelledby={`${titleId}-video`}>
        <div className="tello-media-heading"><h2 id={`${titleId}-video`}>Vídeo do Tello</h2>
          <div className="actions"><button type="button" disabled={videoBusy || !videoStatus?.enabled || videoStatus?.running || !availability.connected} onClick={() => { void videoAction("start"); }}>Iniciar vídeo</button><button type="button" disabled={videoBusy || !videoStatus?.running} onClick={() => { void videoAction("stop"); }}>Parar vídeo</button></div>
        </div>
        <div className="tello-video-placeholder">
          {videoStatus?.running && <img ref={videoImage} className="tello-video" width="960" height="720" data-live={videoLabel === "Vídeo em direto"} src={`/api/tello/video?t=${videoKey}`} alt="Vídeo em direto da câmara do Tello" onLoad={() => setVideoError(false)} onError={() => setVideoError(true)} />}
          {!videoStatus?.running && <p>{videoStatus?.enabled ? "Inicia o stream ao vivo após confirmar a ligação." : "O stream ao vivo está indisponível até ativar o gateway de vídeo."}</p>}
        </div>
        <div className="tello-video-footer"><p className="tello-video-state" role="status">{videoLabel}</p></div>
      </section>
      <TelloMapPanel gps={gps} target={hasTargetLocation ? { latitude: targetLocation.latitude, longitude: targetLocation.longitude, label: selectedIncident?.id } : null}
        onStartSelection={() => dispatchManualPosition({ type: "start", gpsFresh: hardwareGps.fresh })}
        onCancelSelection={() => dispatchManualPosition({ type: "cancel" })}
        onClearPosition={() => dispatchManualPosition({ type: "clear" })}
        onSelectPosition={position => dispatchManualPosition({ type: "select", position, gpsFresh: hardwareGps.fresh })} />
    </div>
    <div className="tello-mission-controls">
      <div className="tello-console-heading"><h2>Consola de pilotagem</h2>
        <button type="button" className="tello-shortcut-trigger" popoverTarget={`${keyboardId}-popover`} aria-label="Atalhos de teclado">? Atalhos</button>
        <div id={`${keyboardId}-popover`} popover="auto" className="tello-shortcuts"><h3>Atalhos de teclado</h3>
          <p id={keyboardId}>Com foco na consola e fora dos campos e botões: setas para deslocar {status?.movementStepCm ?? 30} cm; Q/E para rodar 45°; W/S para subir/descer. Estes atalhos enviam imediatamente um movimento. Espaço para parar e L para aterrar pedem confirmação rápida.</p>
        </div>
      </div>
      <div className="tello-command-actions tello-command-groups" aria-busy={pending}>
        {controlGroups.map((group) => <fieldset className="tello-command-group" key={group.label}>
          <legend>{group.label}{group.step && (group.rotation ? ` (${status?.movementStepCm ?? 30} cm)` : ` · ${status?.movementStepCm ?? 30} cm`)}{group.rotation && " e Rotação"}</legend>
          <div className={`tello-command-pair tello-command-${group.layout}`}>
            {group.actions.map((action) => {
              const label = controlLabels[action] ?? commandDescription(action);
              const accessible = action === "ccw_45" ? "Rodar 45 graus à esquerda" : action === "cw_45" ? "Rodar 45 graus à direita" : undefined;
              return <button type="button" key={action} data-tello-action={action} aria-label={accessible} aria-haspopup="dialog" disabled={!(isRecoveryAction(action) ? availability.recoveryEnabled : availability.enabled) || Boolean(confirmation)} onClick={(event) => openCommand(action, event.currentTarget)}>{view.pending === action ? `${label} - a enviar.` : label}</button>;
            })}
          </div>
        </fieldset>)}
      </div>
      {recoveryConfirmation && <div role="alertdialog" aria-labelledby={`${titleId}-recovery`} aria-describedby={`${descriptionId}-recovery`} aria-modal="false"
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeConfirmation(); } }}>
        <h3 id={`${titleId}-recovery`}>Recuperação rápida: {commandLabel}</h3>
        <p id={`${descriptionId}-recovery`}>Enviar {commandLabel} prioritariamente ao Tello? A espera pelo comando anterior pode ser interrompida. Confirma o resultado no drone e na telemetria.</p>
        <div className="operator-buttons"><button type="button" onClick={closeConfirmation}>Cancelar</button><button ref={recoveryConfirm} type="button" className="primary" disabled={!availability.recoveryEnabled} onClick={() => { void confirmCommand(); }}>Confirmar: {commandLabel}</button></div>
      </div>}
      <p className="tello-feedback" role="status">{pending ? view.pending === "probe" ? "Diagnóstico em curso…" : "A aguardar confirmação do gateway…" : view.feedback}</p>
      <p className="tello-flight-caveat">O GPS do ESP32 e o ACK não confirmam o estado físico do voo.</p>
    </div>
    <details className="tello-diagnostics"><summary>Diagnóstico técnico</summary>
      <TelloTelemetry status={status} elapsedMs={telemetryElapsed} fresh={availability.fresh} />
      <TelloSafetyStatus status={status} mode="diagnostics" />
      {status?.routerMode && <div className="actions"><button type="button" disabled={pending || !availability.connected} onClick={() => setRouterConfirmation(true)}>Configurar TT para router</button><button type="button" disabled={pending} onClick={() => { void discoverTello(); }}>Procurar TT na rede</button></div>}
    </details>
    <dialog ref={dialog} className="operator-device-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); closeConfirmation(); }} onClose={restoreFocus}>
      <div className="operator-device-dialog-heading"><h2 id={titleId}>Confirmar comando Tello: {commandLabel}?</h2></div>
      <div className="operator-device-dialog-form" aria-busy={pending}>
        <p id={descriptionId}>Vais enviar «{commandLabel}» ao Tello real através do gateway. Confirma que a área está livre. O GPS do ESP32 não confirma o estado de voo.</p>
        {!availability.enabled && !pending && <p className="operator-field-error" role="status">Comando bloqueado: é necessária uma ligação recente confirmada e a configuração de voo ativa.</p>}
        {confirmation && error && <p className="operator-field-error" role="alert">{error}</p>}
        {!pending && view.feedback && <p role="status">{view.feedback}</p>}
        {pending && <p role="status">A enviar «{commandLabel}». Aguarda a resposta do gateway.</p>}
        <div className="operator-buttons operator-device-dialog-actions">
          <button ref={cancelButton} type="button" disabled={pending} onClick={closeConfirmation}>Cancelar</button>
          <button type="button" className="primary" disabled={!availability.enabled} onClick={() => { void confirmCommand(); }}>{pending ? "A enviar…" : `Confirmar: ${commandLabel}`}</button>
        </div>
      </div>
    </dialog>
    <dialog ref={routerDialog} className="operator-device-dialog" aria-labelledby={`${titleId}-router`} onClose={() => setRouterConfirmation(false)}>
      <div className="operator-device-dialog-heading"><h2 id={`${titleId}-router`}>Configurar TT para a rede router?</h2></div>
      <div className="operator-device-dialog-form"><p>O TT vai mudar para o modo router e a ligação atual pode ser interrompida. Confirma que o hotspot configurado está disponível.</p><div className="operator-buttons operator-device-dialog-actions"><button type="button" onClick={() => { setRouterConfirmation(false); routerDialog.current?.close(); }}>Cancelar</button><button type="button" className="primary" disabled={pending} onClick={() => { void configureRouter(); }}>Configurar router</button></div></div>
    </dialog>
  </section>;
}
