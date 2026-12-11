import { gpsDroneView } from "./gpsDrone.js";

export const telloCommands = [
  ["takeoff", "Descolar"], ["land", "Aterrar"], ["stop", "Parar movimento"],
  ["forward", "Frente"], ["back", "Trás"], ["left", "Esquerda"], ["right", "Direita"],
  ["up", "Subir"], ["down", "Descer"], ["ccw_45", "↺ 45°"], ["cw_45", "↻ 45°"],
];
export const isRecoveryAction = action => action === "stop" || action === "land";

export function telloVideoState(video, connected, imageError) {
  if (!connected) return video?.running ? "Sem sinal / Drone desligado" : "A aguardar ligação";
  if (!video?.enabled) return "Vídeo indisponível";
  if (!video.running) return video.lastError ? "Sem sinal / Drone desligado" : "A aguardar ligação";
  if (imageError || video.signal === "no_signal" || video.signal === "stopped") return "Sem sinal / Drone desligado";
  if (video.signal === "live") return "Vídeo em direto";
  return "A carregar stream";
}

export function validMissionLocation(location) {
  return Number.isFinite(location?.latitude) && Math.abs(location.latitude) <= 90 &&
    Number.isFinite(location?.longitude) && Math.abs(location.longitude) <= 180;
}

export function telloGpsView(drone, elapsed, connected) {
  const position = validMissionLocation(drone?.lastPosition) ? drone.lastPosition : null;
  return { position, fresh: Boolean(position && drone && gpsDroneView(drone, elapsed, connected).fresh) };
}

export const initialTelloState = {
  status: null, phase: "loading", updatedAt: null, pending: null, updating: false, error: "", feedback: "",
};

export function telloAvailability(view, now = Date.now()) {
  const fresh = view.phase === "fresh" && view.updatedAt !== null && now - view.updatedAt >= 0 && now - view.updatedAt <= 6000;
  const connected = Boolean(fresh && view.status?.enabled !== false && view.status?.connected && !view.status?.lastError);
  const uncertain = view.status?.uncertain || view.status?.lastCommand?.state === "uncertain" && !view.status?.lastCommand?.resolvedAt;
  const battery = telloTelemetryView(view.status, view.updatedAt === null ? 0 : now - view.updatedAt, fresh);
  return { fresh, connected,
    enabled: Boolean(connected && view.status?.flightEnabled && !view.pending && !uncertain && !view.status?.movementInProgress &&
      battery.batteryFresh && view.status?.batteryPercent >= 20),
    recoveryEnabled: Boolean(view.status?.enabled !== false && view.status?.flightEnabled && !isRecoveryAction(view.pending)) };
}

export function telloTelemetryView(status, elapsedMs = 0, gatewayFresh = true) {
  const now = status?.serverTime + Math.max(0, elapsedMs);
  const age = at => Number.isFinite(at) && Number.isFinite(now) && now >= at ? now - at : null;
  const batteryAgeMs = age(status?.batteryUpdatedAt), stateAgeMs = age(status?.lastStateAt);
  const enabled = status?.enabled !== false && Boolean(status?.configured);
  return { batteryAgeMs, stateAgeMs,
    batteryFresh: enabled && gatewayFresh && status?.batteryFresh === true && batteryAgeMs !== null && batteryAgeMs <= 5000,
    stateFresh: enabled && gatewayFresh && status?.stateListening === true && status?.stateFresh === true && stateAgeMs !== null && stateAgeMs <= 5000 };
}

const keys = {
  ArrowUp: "forward", ArrowDown: "back", ArrowLeft: "left", ArrowRight: "right",
  w: "up", s: "down", q: "ccw_45", e: "cw_45", " ": "stop", l: "land",
};

export function telloShortcut(event, { inConsole, enabled, recoveryEnabled = enabled, busy, modalOpen }) {
  const action = keys[event.key?.length === 1 ? event.key.toLowerCase() : event.key];
  if (!action || !inConsole || (isRecoveryAction(action) ? !recoveryEnabled : !enabled || busy) || modalOpen || event.defaultPrevented || event.repeat || event.isComposing ||
      event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.target?.isContentEditable || event.target?.closest?.(
    'input, select, textarea, button, a, summary, .leaflet-container, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="listbox"], [role="option"], dialog, [role="dialog"]',
  )) return null;
  return action;
}

// Owns the request lock independently of React renders. Commands are never retried.
export function createTelloController({ request, onChange, clock = Date.now, schedule = setTimeout, cancel = clearTimeout, timeoutMs = 25000 }) {
  let view = { ...initialTelloState }, active = true, sequence = 0, poll = null, operation = null, timer = null;
  const publish = (patch) => { if (active) { view = { ...view, ...patch }; onChange(view); } };
  const schedulePoll = () => {
    cancel(timer);
    if (active) timer = schedule(() => { void refresh(); }, 3000);
  };
  async function send(path, body, controller) {
    let abort;
    const interrupted = new Promise((_, reject) => {
      abort = () => reject(controller.signal.reason ?? new Error("Pedido cancelado."));
      controller.signal.addEventListener("abort", abort, { once: true });
    });
    const deadline = schedule(() => controller.abort(new Error("A central não respondeu a tempo. O resultado do pedido não foi confirmado.")), timeoutMs);
    try { return await Promise.race([request(path, body, { signal: controller.signal }), interrupted]); }
    finally { cancel(deadline); controller.signal.removeEventListener("abort", abort); }
  }
  async function refresh() {
    if (!active || poll || operation) return false;
    cancel(timer);
    const controller = new AbortController(), ticket = ++sequence;
    poll = controller;
    publish({ updating: true });
    try {
      const status = await send("tello/status", undefined, controller);
      if (active && ticket === sequence) publish({ status, phase: "fresh", updatedAt: clock(), error: "" });
    } catch (error) {
      if (active && ticket === sequence) publish({ phase: "error", error: error.message });
    } finally {
      if (active && ticket === sequence) { poll = null; publish({ updating: false }); schedulePoll(); }
    }
    return true;
  }
  async function execute(action) {
    const recovery = isRecoveryAction(action), availability = telloAvailability(view, clock());
    if (!active || (recovery ? !availability.recoveryEnabled : operation || (action !== "probe" &&
        (!telloCommands.some(([key]) => key === action) || !availability.enabled)))) return false;
    const ticket = ++sequence, controller = new AbortController();
    // Cancel only the browser's wait. The priority recovery request reaches the server,
    // which serializes transport and isolates the previous command's late ACK.
    if (recovery) operation?.abort();
    operation = controller;
    poll?.abort(); poll = null; cancel(timer);
    publish({ pending: action, updating: false, feedback: "", error: "" });
    try {
      const body = action === "probe" ? {} : { action, confirmation: `COMANDAR TELLO ${action}` };
      const status = await send(action === "probe" ? "tello/probe" : "tello/command", body, controller);
      if (!active || ticket !== sequence) return false;
      const disabled = status.enabled === false;
      const success = !disabled && (recovery ? status.lastCommand?.state === "acked" && status.lastCommand.action === action :
        !status.lastError && status.connected === true);
      publish({ status, phase: "fresh", updatedAt: clock(), feedback: disabled ?
        (status.disabledReason || "Gateway Tello desativado no backend (TELLO_ENABLED=false).") : recovery && success ?
          "Recuperação aceite pelo Tello. Testa a ligação antes de novos movimentos; confirma o estado pela telemetria." : !success ?
          "O diagnóstico não confirmou a ligação ao Tello." : action === "probe" ?
            "Handshake SDK confirmado (command → ok) e bateria recebida. Consulta separadamente o estado UDP 8890." : "Comando aceite pelo gateway." });
      return success;
    } catch (error) {
      if (active && ticket === sequence) publish({ phase: "error", error: error.message,
        ...(action !== "probe" && !(error.status >= 400 && error.status < 500) ? { status: { ...view.status, connected: false, uncertain: true,
          lastCommand: { state: "uncertain", action } } } : {}),
        feedback: action === "probe" ? "Não foi possível concluir o diagnóstico." : error.status >= 400 && error.status < 500 ?
          "Comando não concluído. Consulta o erro apresentado." : "Resultado do comando não confirmado. Verifica o Tello antes de voltar a comandar." });
      return false;
    } finally {
      if (active && ticket === sequence) { operation = null; publish({ pending: null }); schedulePoll(); }
    }
  }
  return {
    refresh, execute, getSnapshot: () => view,
    clearFeedback: () => publish({ feedback: "" }),
    dispose() { active = false; sequence++; cancel(timer); poll?.abort(); operation?.abort(); },
  };
}
