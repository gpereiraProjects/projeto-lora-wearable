import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, date } from "./client.js";
import { telloDestinationLabel } from "./operatorPresentation.js";
import { CustomSelect } from "./CustomSelect.jsx";
import {
  createTelloController, initialTelloState, telloAvailability, telloCommands,
  telloGpsView, telloShortcut, validMissionLocation,
} from "./telloControl.js";

const controlGroups = [
  { label: "Voo / ligação", actions: ["takeoff", "land", "stop"], connection: true },
  { label: "Deslocação", actions: ["forward_20", "back_20", "left_20", "right_20"] },
  { label: "Altitude", actions: ["up_20", "down_20"] },
];
const openDialogSelector = 'dialog[open], [role="dialog"]:not([hidden]):not([aria-hidden="true"]), [role="alertdialog"]:not([hidden]):not([aria-hidden="true"])';

function MissionMap({ drone, fresh, target }) {
  const element = useRef(null), instance = useRef(null), layer = useRef(null);
  const [tileError, setTileError] = useState(false);
  const points = useMemo(() => [
    drone && { label: fresh ? "GPS recente do ESP32" : "Última posição do ESP32 — desatualizada", point: [drone.latitude, drone.longitude], color: fresh ? "var(--lg-map-confirmed)" : "var(--lg-map-warning)", stale: !fresh },
    target && { label: "Local do alerta de destino", point: [target.latitude, target.longitude], color: "var(--lg-map-ink)" },
  ].filter(Boolean), [drone?.latitude, drone?.longitude, fresh, target?.latitude, target?.longitude]);
  useEffect(() => {
    if (!element.current || !points.length) return undefined;
    const map = L.map(element.current, { scrollWheelZoom: false }).setView(points[0].point, 16);
    instance.current = map;
    setTileError(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).on("tileerror", () => setTileError(true)).addTo(map);
    layer.current = L.layerGroup().addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(element.current);
    return () => { observer.disconnect(); map.remove(); instance.current = null; layer.current = null; };
  }, [points.length]);
  useEffect(() => {
    if (!layer.current || !points.length) return;
    layer.current.clearLayers();
    for (const item of points) L.circleMarker(item.point, {
      radius: 9, color: item.color, fillColor: item.color, fillOpacity: 1, weight: 3, dashArray: item.stale ? "4 4" : undefined,
    }).bindTooltip(item.label).addTo(layer.current);
    if (points.length === 1) instance.current?.setView(points[0].point, 16, { animate: false });
    else instance.current?.fitBounds(L.latLngBounds(points.map((item) => item.point)), { padding: [30, 30], maxZoom: 17, animate: false });
  }, [points]);
  if (!points.length) return <p className="drone-map-empty">O mapa aparece quando o ESP32 ou o alerta tiver uma posição GPS válida.</p>;
  return <>
    <div ref={element} className="drone-map-canvas tello-mission-map" role="region" aria-label="Mapa da missão do Tello" />
    {tileError && <p role="status">Mapa indisponível; as coordenadas continuam visíveis.</p>}
  </>;
}

<<<<<<< HEAD
export function TelloMissionPanel({ drones = [], incidents = [] }) {
  const [status, setStatus] = useState(null), [video, setVideo] = useState(null), [feedback, setFeedback] = useState(""), [selectedId, setSelectedId] = useState("");
  const targets = useMemo(() => incidents.filter((incident) => validLocation(incident.location)), [incidents]);
  const target = targets.find((incident) => incident.id === selectedId) ?? targets[0];
  const drone = drones[0]?.lastPosition;
  async function refresh() { try { const [nextStatus, nextVideo] = await Promise.all([api("tello/status"), api("tello/video/status")]); setStatus(nextStatus); setVideo(nextVideo); } catch (error) { setFeedback(error.message); } }
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 3000); return () => clearInterval(timer); }, []);
  async function probe() { setFeedback(""); try { setStatus(await api("tello/probe", {})); setFeedback("Diagnóstico concluído."); } catch (error) { setFeedback(error.message); } }
  async function command(action) {
    const confirmation = `COMANDAR TELLO ${action}`;
    if (!window.confirm(`Confirmar comando Tello: ${action}?`)) return;
    setFeedback(""); try { setStatus(await api("tello/command", { action, confirmation })); setFeedback("Comando aceite pelo gateway."); } catch (error) { setFeedback(error.message); }
  }
  async function startVideo() { setFeedback(""); try { setVideo(await api("tello/video/start", {})); setFeedback("A aguardar os primeiros fotogramas do Tello."); } catch (error) { setFeedback(error.message); } }
  async function stopVideo() { setFeedback(""); try { setVideo(await api("tello/video/stop", {})); setFeedback("Vídeo do Tello parado."); } catch (error) { setFeedback(error.message); } }
  async function configureRouter() {
    if (!window.confirm("Configurar o TT para a rede Xiaomi 13T? O drone irá reiniciar e a ligação atual será interrompida.")) return;
    setFeedback("");
    try { setStatus(await api("tello/router", {})); setFeedback("Configuração aceite. Aguarda o reinício do TT e liga o PC ao hotspot Xiaomi 13T."); }
    catch (error) { setFeedback(error.message); }
  }
  async function discoverTello() { setFeedback(""); try { setStatus(await api("tello/discover", {})); setFeedback("TT encontrado no Xiaomi 13T."); } catch (error) { setFeedback(error.message); } }
  useEffect(() => {
    const keys = { w: "forward_20", s: "back_20", a: "left_20", d: "right_20", ArrowUp: "up_20", ArrowDown: "down_20", " ": "stop", l: "land" };
    const handler = (event) => { if (!status?.flightEnabled || event.repeat || (event.target instanceof Element && event.target.matches("input, select, textarea, button"))) return; const action = keys[event.key]; if (!action) return; event.preventDefault(); void command(action); };
    window.addEventListener("keydown", handler); return () => window.removeEventListener("keydown", handler);
  }, [status?.flightEnabled]);
  const enabled = Boolean(status?.flightEnabled);
  return <section className="panel tello-mission-panel" aria-label="Consola manual do Tello">
    <div className="panel-head"><div><h2>Consola manual Tello</h2><p>O operador orienta o drone. O GPS exibido é do módulo ESP32 e não confirma estado de voo.</p></div><span className={"badge " + (status?.connected ? "good" : "danger")}>{status?.connected ? "Tello disponível" : "Tello não confirmado"}</span></div>
    <div className="tello-mission-grid"><div className="tello-video-placeholder">{video?.running ? <img className="tello-video" src="/api/tello/video" alt="Vídeo em direto da câmara do Tello" onError={() => setFeedback("O navegador não recebeu vídeo do Tello.")} /> : <><strong>Vídeo do Tello</strong><p>{video?.enabled ? "Pronto para iniciar." : "Configura o gateway local de vídeo para disponibilizar a câmara."}</p></>}</div><div><MissionMap drone={drone} target={target?.location} /><p className="tello-map-key"><span>GPS ESP32</span><span>Local do alerta</span></p></div></div>
    <div className="tello-mission-controls"><label>Alerta de destino<select value={target?.id ?? ""} onChange={(event) => setSelectedId(event.target.value)}>{!targets.length && <option value="">Sem alerta com GPS válido</option>}{targets.map((incident) => <option value={incident.id} key={incident.id}>{incident.id} · {date(incident.createdAt)}</option>)}</select></label><dl><div><dt>Gateway</dt><dd>{status?.configured ? status.host ?? "Por procurar" : "Não configurado"}</dd></div><div><dt>Bateria Tello</dt><dd>{status?.batteryPercent ?? "—"}%</dd></div><div><dt>Última resposta</dt><dd>{date(status?.lastSeen)}</dd></div></dl><div className="actions"><button type="button" onClick={probe}>Testar ligação Tello</button><button type="button" onClick={configureRouter}>Ligar ao Xiaomi 13T</button>{status?.routerMode && <button type="button" onClick={discoverTello}>Procurar TT no Xiaomi</button>}<button type="button" disabled={!video?.enabled || video?.running || !status?.host} onClick={startVideo}>Iniciar vídeo</button><button type="button" disabled={!video?.running} onClick={stopVideo}>Parar vídeo</button>{commands.map(([action, label]) => <button type="button" key={action} disabled={!enabled} onClick={() => command(action)}>{label}</button>)}</div>{!enabled && <p className="drone-notice">Os comandos físicos estão bloqueados. Para os ativar, o gateway Tello precisa de ser configurado e validado neste PC.</p>}<p className="drone-notice">Teclas quando ativado: W/A/S/D para deslocar, ↑/↓ para altitude, Espaço para parar e L para aterrar. Cada comando pede confirmação.</p>{status?.lastError && <p className="error" role="alert">{status.lastError}</p>}{video?.lastError && <p className="error" role="alert">Vídeo: {video.lastError}</p>}{feedback && <p role="status">{feedback}</p>}</div>
=======
export function TelloMissionPanel({ drones = [], incidents = [], connected = false, technicians = new Map(), sessions = new Map(), devices = new Map() }) {
  const [view, setView] = useState(initialTelloState), [selectedId, setSelectedId] = useState("");
  const [confirmation, setConfirmation] = useState(null), [, setTick] = useState(0);
  const requests = useRef(null), consoleRef = useRef(null), dialog = useRef(null), cancelButton = useRef(null);
  const origin = useRef(null), confirmationLock = useRef(null), gpsClock = useRef({ serverTime: null, start: 0 });
  const titleId = useId(), descriptionId = useId(), keyboardId = useId();
  const targets = useMemo(() => incidents.filter((incident) => validMissionLocation(incident.location)), [incidents]);
  const target = targets.find((incident) => String(incident.id) === selectedId) ?? targets[0];
  const gpsDrone = drones[0];
  useEffect(() => {
    const controller = createTelloController({ request: api, onChange: setView });
    requests.current = controller;
    void controller.refresh();
    return () => { controller.dispose(); requests.current = null; };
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
  const gps = telloGpsView(gpsDrone, elapsed, connected);
  const availability = telloAvailability(view);
  const pending = Boolean(view.pending);
  const status = view.status;
  const commandLabel = telloCommands.find(([action]) => action === confirmation)?.[1];

  useEffect(() => {
    if (confirmation && !dialog.current.open) { dialog.current.showModal(); cancelButton.current?.focus(); }
  }, [confirmation]);
  useEffect(() => {
    if (confirmation || !origin.current) return;
    const trigger = origin.current;
    origin.current = null;
    if (trigger.isConnected && !trigger.disabled) trigger.focus();
    else consoleRef.current?.focus();
  }, [confirmation]);

  function openCommand(action, trigger) {
    if (confirmationLock.current || document.querySelector(openDialogSelector) ||
        !requests.current || !telloAvailability(requests.current.getSnapshot()).enabled) return;
    confirmationLock.current = action;
    origin.current = trigger;
    requests.current.clearFeedback();
    setConfirmation(action);
  }
  function closeConfirmation() {
    if (requests.current?.getSnapshot().pending) return;
    dialog.current.close();
  }
  function restoreFocus() {
    confirmationLock.current = null;
    setConfirmation(null);
  }
  async function confirmCommand() {
    const action = confirmationLock.current;
    if (action && await requests.current?.execute(action)) dialog.current?.close();
  }
  function keyDown(event) {
    const action = telloShortcut(event, {
      inConsole: event.currentTarget.contains(event.target), enabled: availability.enabled,
      busy: pending || Boolean(confirmationLock.current),
      modalOpen: Boolean(document.querySelector(openDialogSelector)),
    });
    if (!action) return;
    event.preventDefault();
    openCommand(action, consoleRef.current.querySelector(`[data-tello-action="${action}"]`));
  }
  const badgeLabel = !availability.fresh ? (view.phase === "loading" ? "A consultar gateway" : "Estado desatualizado") :
    availability.connected ? "Tello disponível" : "Tello não confirmado";
  const error = view.error || status?.lastError;

  return <section ref={consoleRef} className="panel tello-mission-panel" aria-label="Consola manual do Tello" tabIndex={0} aria-describedby={keyboardId} onKeyDown={keyDown}>
    <div className="panel-head"><div><h2>Consola manual Tello</h2><p>O operador orienta o drone. O GPS exibido é do módulo ESP32 e não confirma estado de voo.</p></div>
      <span role="status" className={`badge ${availability.connected ? "good" : "work-badge-warning"}`}>{badgeLabel}</span>
    </div>
    <div className="tello-mission-grid">
      <div className="tello-video-placeholder"><strong>Vídeo do Tello</strong><p>O stream ao vivo será ligado a um gateway local de vídeo quando a ligação ao drone estiver validada.</p></div>
      <div className="tello-map-panel">
        <MissionMap drone={gps.position} fresh={gps.fresh} target={target?.location} />
        <p className="tello-map-key"><span data-gps={gps.fresh ? "fresh" : "stale"}>{gps.position ? gps.fresh ? "GPS ESP32 recente" : "GPS ESP32 desatualizado" : "ESP32 sem posição válida"}</span><span>Local do alerta</span></p>
        {gps.position && <p className="tello-coordinates">ESP32: <span className="operator-identifier">{gps.position.latitude.toFixed(6)}, {gps.position.longitude.toFixed(6)}</span></p>}
        {target && <p className="tello-coordinates">Destino: <span className="operator-identifier">{target.location.latitude.toFixed(6)}, {target.location.longitude.toFixed(6)}</span></p>}
        {gps.position && !gps.fresh && <p className="drone-notice orange">Última posição conhecida — não representa uma posição atual confirmada.</p>}
      </div>
    </div>
    <div className="tello-mission-controls">
      <CustomSelect label="Alerta de destino" title={target ? String(target.id) : undefined} value={target?.id ?? ""} disabled={pending || Boolean(confirmation)} onChange={(event) => setSelectedId(event.target.value)}>
        {!targets.length && <option value="">Sem alerta com GPS válido</option>}
        {targets.map((incident) => <option value={incident.id} key={incident.id}>{telloDestinationLabel(incident, { technicians, sessions, devices })}</option>)}
      </CustomSelect>
      <dl className="tello-gateway-values"><div><dt>Gateway</dt><dd className={status?.host ? "operator-identifier" : undefined}>{status?.configured ? status.host : "Não configurado"}</dd></div>
        <div><dt>Bateria Tello{!availability.connected && status?.batteryPercent != null ? " (última leitura)" : ""}</dt><dd>{status?.batteryPercent == null ? "Não disponível" : `${status.batteryPercent}%`}</dd></div>
        <div><dt>Última resposta</dt><dd>{date(status?.lastSeen)}</dd></div>
      </dl>
      <div className="tello-command-actions tello-command-groups" aria-busy={pending}>
        {controlGroups.map((group) => <fieldset className="tello-command-group" key={group.label}>
          <legend>{group.label}</legend>
          <div className="tello-command-pair">
            {group.connection && <button className="tello-connection-action" type="button" disabled={pending || Boolean(confirmation)} onClick={() => { void requests.current?.execute("probe"); }}>{view.pending === "probe" ? "A testar ligação." : "Testar ligação Tello"}</button>}
            {group.actions.map((action) => {
              const label = telloCommands.find(([key]) => key === action)[1];
              return <button type="button" key={action} data-tello-action={action} aria-haspopup="dialog" disabled={!availability.enabled || Boolean(confirmation)} onClick={(event) => openCommand(action, event.currentTarget)}>{view.pending === action ? `${label} — a enviar.` : label}</button>;
            })}
          </div>
        </fieldset>)}
      </div>
      {!availability.fresh && <p className="drone-notice orange">{view.phase === "loading" ? "A consultar o gateway." : "Estado do gateway desatualizado ou indisponível. Os últimos dados podem estar desatualizados."} Os comandos ficam bloqueados até existir uma atualização válida.</p>}
      {availability.fresh && !availability.connected && <p className="drone-notice orange">Ligação recente ao Tello não confirmada. Testa a ligação antes de comandar.</p>}
      {availability.fresh && !status?.flightEnabled && <p className="drone-notice">Os comandos físicos estão bloqueados na configuração do gateway deste PC.</p>}
      <p id={keyboardId} className="drone-notice">Com o foco na consola e fora dos campos e botões: W/A/S/D para deslocar, ↑/↓ para altitude, Espaço para parar e L para aterrar. Cada comando pede confirmação.</p>
      {error && <p className="operator-field-error" role="alert">{error}</p>}
      <p className="tello-feedback" role="status">{pending ? view.pending === "probe" ? "Diagnóstico em curso…" : "A aguardar confirmação do gateway…" : view.feedback}</p>
    </div>
    <dialog ref={dialog} className="operator-device-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); closeConfirmation(); }} onClose={restoreFocus}>
      <div className="operator-device-dialog-heading"><h2 id={titleId}>Confirmar comando Tello: {commandLabel}?</h2></div>
      <div className="operator-device-dialog-form" aria-busy={pending}>
        <p id={descriptionId}>Vais enviar «{commandLabel}» ao Tello real através do gateway. Confirma que a área está livre. O GPS do ESP32 não confirma o estado de voo.</p>
        {!availability.enabled && !pending && <p className="operator-field-error" role="status">Comando bloqueado: é necessária uma ligação recente confirmada e a configuração de voo ativa.</p>}
        {error && <p className="operator-field-error" role="alert">{error}</p>}
        {!pending && view.feedback && <p role="status">{view.feedback}</p>}
        {pending && <p role="status">A enviar «{commandLabel}». Aguarda a resposta do gateway.</p>}
        <div className="operator-buttons operator-device-dialog-actions">
          <button ref={cancelButton} type="button" disabled={pending} onClick={closeConfirmation}>Cancelar</button>
          <button type="button" className="primary" disabled={!availability.enabled} onClick={() => { void confirmCommand(); }}>{pending ? "A enviar…" : `Confirmar: ${commandLabel}`}</button>
        </div>
      </div>
    </dialog>
>>>>>>> d18d006ef6e3cf6a90a13de2044a9c126ca6fb64
  </section>;
}
