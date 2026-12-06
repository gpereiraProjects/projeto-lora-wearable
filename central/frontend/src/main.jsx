import { CustomSelect } from "./CustomSelect.jsx";
import { GpsDronePanel } from "./GpsDronePanel.jsx";
import { DronePanel } from "./DronePanel.jsx";
import { IncidentDroneDispatch } from "./IncidentDroneDispatch.jsx";
import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import {
  LayoutDashboard,
  Radio,
  Activity,
  Bell,
  History,
  FlaskConical,
  Sun,
  Moon,
  Users,
  ClipboardList,
  Settings,
  LogOut,
  Volume2,
  VolumeX,
} from "lucide-react";
import { faults, faultLabels, profiles } from "./domain.js";
import { api, useRealtime, date } from "./client.js";
import { DeviceLocation, PositionDetails } from "./PositionDetails.jsx";
import {
  DeviceRegistration,
  DeviceIdentity,
  TechnicianDevice,
} from "./DeviceManagement.jsx";
import { AlertModal } from "./AlertModal.jsx";
import { DeviceMap } from "./DeviceMap.jsx";
import { WearableDashboard } from "./WearableDashboard.jsx";
import { BrandMark } from "./BrandMark.jsx";
import { Login } from "./Login.jsx";
import { ActiveWork, WorkSetup } from "./TechnicianWork.jsx";
import { TaskSelect } from "./WorkSelect.jsx";
import { taskName } from "./work.js";
import { pendingWorkLabel, pendingWorkState } from "./pendingWork.js";
import "./style.css";
const statuses = {
  warning: "Aviso",
  emergency: "Emergência",
  "awaiting-confirmation": "A pedir confirmação",
  responded: "Técnico respondeu — aguarda avaliação",
  closed: "Encerrado",
};
function Badge({ children, danger = false }) {
  return (
    <span className={"badge " + (danger ? "danger" : "good")}>{children}</span>
  );
}
function Theme() {
  const [light, setLight] = useState(
    localStorage.getItem("guardian-theme") !== "dark",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    localStorage.setItem("guardian-theme", light ? "light" : "dark");
  }, [light]);
  return (
    <button
      aria-label="Alternar tema"
      className="icon-button"
      onClick={() => setLight(!light)}
    >
      {light ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}
function Mobile({ user, onLogout }) {
  const { state, connected, ready } = useRealtime(),
    key = "guardian-pending-" + user.id;
  const [pending, setPending] = useState(() => {
    try {
      const item = JSON.parse(localStorage.getItem(key) ?? "null");
      if (item?.body?.action === "location") {
        return item;
      }
      if (item?.body) {
        delete item.body.location;
        delete item.body.responsibleId;
        localStorage.setItem(key, JSON.stringify(item));
      }
      return item;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState(""),
    [syncing, setSyncing] = useState(false),
    [checking, setChecking] = useState(false),
    [confirmedWork, setConfirmedWork] = useState(null),
    [remoteState, setRemoteState] = useState(null),
    [confirmDiscard, setConfirmDiscard] = useState(false),
    [confirmReapply, setConfirmReapply] = useState(false),
    [info, setInfo] = useState("");
  const lock = useRef(false),
    queueRef = useRef(pending),
    reviewRequired = useRef(false),
    cancelDiscard = useRef(null);
  queueRef.current = pending;
  useEffect(() => {
    if (confirmDiscard) cancelDiscard.current?.focus();
  }, [confirmDiscard]);
  const serverWork = state.sessions.find((session) => !session.endedAt);
  const confirmedVersion = state.sessions.find((session) => session.id === confirmedWork?.id)?.version ?? 0;
  const work = confirmedWork && confirmedVersion < confirmedWork.version
    ? (confirmedWork.endedAt ? null : confirmedWork)
    : serverWork;
  const device = state.devices.find((d) => d.id === work?.deviceId);
  const pendingLabel = pendingWorkLabel(pending, state.tasks);
  const reviewed = pending && remoteState?.operationId === pending.body?.operationId
    ? pendingWorkState(pending, remoteState.data.sessions) : null;
  const changedVersion = reviewed?.target && pending.body?.expectedVersion !== reviewed.target.version;
  function clearPending() {
    localStorage.removeItem(key);
    queueRef.current = null;
    setPending(null);
    setRemoteState(null);
    setConfirmDiscard(false);
    setConfirmReapply(false);
    reviewRequired.current = false;
  }
  async function sync(item = queueRef.current, automatic = false) {
    if (!item || item.body?.action === "location" || lock.current || (automatic && reviewRequired.current)) return;
    lock.current = true;
    setSyncing(true);
    setError("");
    setInfo("");
    try {
      const result = await api(item.path, item.body);
      if (result.work) setConfirmedWork(result.work);
      clearPending();
      setInfo(`Sincronizado: ${pendingWorkLabel(item, state.tasks)}.`);
    } catch (e) {
      if (e.status === 409) {
        reviewRequired.current = true;
        setRemoteState(null);
      }
      setError(
        e.status === 409
          ? "A sessão mudou na central. Verifica o estado atual antes de reaplicar esta ação."
          : `Não foi possível sincronizar ${pendingWorkLabel(item, state.tasks)}. ${e.message || "Confirma a ligação e tenta novamente."}`,
      );
    } finally {
      lock.current = false;
      setSyncing(false);
    }
  }
  useEffect(() => {
    const resume = () => void sync(queueRef.current, true);
    window.addEventListener("online", resume);
    return () => window.removeEventListener("online", resume);
  }, []);
  useEffect(() => {
    if (connected && queueRef.current) void sync(queueRef.current, true);
  }, [connected]);
  async function reconcile() {
    const item = queueRef.current;
    if (!item || lock.current) return;
    lock.current = true;
    setChecking(true);
    setError("");
    setInfo("");
    try {
      const current = await api("state");
      if (queueRef.current?.body?.operationId !== item.body?.operationId) return;
      const result = pendingWorkState(item, current.sessions);
      if (result.applied) {
        setConfirmedWork(result.applied);
        clearPending();
        setInfo(`A central já tinha registado: ${pendingWorkLabel(item, current.tasks)}.`);
      } else {
        setRemoteState({ operationId: item.body.operationId, data: { sessions: current.sessions } });
        reviewRequired.current = true;
        setInfo("A ação ainda não consta do histórico da central. Revê a sessão antes de tentar novamente.");
      }
    } catch (e) {
      setError(`Não foi possível consultar a central. ${e.message || "Tenta novamente quando houver ligação."}`);
    } finally {
      lock.current = false;
      setChecking(false);
    }
  }
  function reapply() {
    const item = queueRef.current;
    if (!item || !["task", "extend", "finish"].includes(item.body?.action) || !reviewed?.target || reviewed.target.endedAt || !changedVersion || lock.current) return;
    const updated = { ...item, body: { ...item.body, expectedVersion: reviewed.target.version } };
    localStorage.setItem(key, JSON.stringify(updated));
    queueRef.current = updated;
    setPending(updated);
    setRemoteState(null);
    setConfirmReapply(false);
    reviewRequired.current = false;
    void sync(updated);
  }
  function submit(path, body) {
    if (queueRef.current || lock.current) return;
    const item = {
      path,
      body: { ...body, operationId: crypto.randomUUID() },
      queuedAt: new Date().toISOString(),
    };
    localStorage.setItem(key, JSON.stringify(item));
    queueRef.current = item;
    setPending(item);
    setRemoteState(null);
    setInfo("");
    if (navigator.onLine) void sync(item);
  }
  function action(action, extra = {}) {
    if (work)
      submit("work/" + work.id + "/action", {
        expectedVersion: work.version,
        action,
        ...extra,
      });
  }
  return (
    <div className="technician-shell technician-v2-shell lg-scope">
      <header className="technician-header">
        <div className="guardian-wordmark">
          <BrandMark />
          <strong>LoRa Guardian</strong>
        </div>
        <div className="header-actions">
          <Theme />
          <button onClick={onLogout}>Sair</button>
        </div>
      </header>
      <main className="technician-main">
        <div className="technician-status">
          <strong>Bem-vindo, {user.name}!</strong>
          <p role="status">{connected ? "Ligação em tempo real ativa" : "Ligação em tempo real indisponível"}</p>
        </div>
        {pending && <div className="notice technician-pending" aria-labelledby="pending-work-title">
          <strong id="pending-work-title" role="status">{syncing ? "A sincronizar" : checking ? "A consultar a central" : "Ação guardada neste navegador"}</strong>
          <p><strong>{pendingLabel}</strong></p>
          <p>Guardada às {date(pending.queuedAt)}. Enquanto estiver pendente, não podes registar outra alteração.</p>
          {pending.body?.action === "location" && <p>Esta ação foi guardada numa versão anterior e já não pode ser enviada. Verifica o estado na central antes de confirmar o descarte.</p>}
          {reviewed && <div className="technician-pending-review" role="status">
            {reviewed.target ? <p>Na central: trabalho {reviewed.target.endedAt ? "terminado" : "em curso"} em {reviewed.target.site}, versão {reviewed.target.version}. Esta ação ainda não consta do histórico.</p>
                : reviewed.active ? <p>Na central existe outro trabalho em curso em {reviewed.active.site}. Esta ação não consta do histórico.</p>
                  : <p>{pending.path === "work/start" ? "A central não apresenta um trabalho em curso." : "A sessão desta ação não existe na central."}</p>}
            {changedVersion && reviewed.target && !reviewed.target.endedAt && pending.body?.action !== "location" &&
              <p>A sessão mudou depois de guardares a ação. Confirma a reaplicação com a versão atual ou conserva a ação para rever mais tarde.</p>}
          </div>}
          <div className="technician-pending-actions">
            <button type="button" onClick={reconcile} disabled={syncing || checking}>Verificar estado na central</button>
            <button type="button" onClick={() => sync()} disabled={syncing || checking || pending.body?.action === "location" || (reviewRequired.current && !reviewed) || !!changedVersion || !!(reviewed && (reviewed.target?.endedAt || (!reviewed.target && (reviewed.active || pending.path !== "work/start"))))}>
              Tentar sincronizar
            </button>
            {changedVersion && reviewed.target && !reviewed.target.endedAt && ["task", "extend", "finish"].includes(pending.body?.action) &&
              <button type="button" onClick={() => setConfirmReapply(true)} disabled={syncing || checking}>Reaplicar ao estado atual</button>}
            <button type="button" onClick={() => setConfirmDiscard(true)} disabled={syncing || checking}>Descartar ação guardada</button>
          </div>
          {confirmReapply && reviewed?.target && !reviewed.target.endedAt && <div className="technician-pending-confirm" role="group" aria-label="Confirmar reaplicação">
            <p>Queres aplicar «{pendingLabel}» à versão {reviewed.target.version} do trabalho em {reviewed.target.site}? A central poderá ter mudado novamente desde a consulta.</p>
            <button type="button" onClick={() => setConfirmReapply(false)}>Manter ação guardada</button>
            <button type="button" className="primary" disabled={syncing || checking} onClick={reapply}>Confirmar reaplicação</button>
          </div>}
          {confirmDiscard && <div className="technician-pending-confirm" role="group" aria-label="Confirmar descarte" onKeyDown={(event) => {
            if (event.key === "Escape") setConfirmDiscard(false);
          }}>
            <p>Descartar «{pendingLabel}» deste navegador? Se a central ainda não a registou, esta ação perde-se. Podes verificar o estado na central antes de decidir.</p>
            <button type="button" ref={cancelDiscard} onClick={() => setConfirmDiscard(false)}>Conservar ação</button>
            <button type="button" className="technician-destructive" disabled={syncing || checking} onClick={() => {
              if (queueRef.current?.body?.operationId !== pending.body?.operationId) return;
              clearPending();
              setError("");
              setInfo("Ação guardada descartada neste navegador. Confirma o estado atual da central antes de registar outra alteração.");
            }}>Confirmar descarte</button>
          </div>}
        </div>}
        {info && <p className="notice" role="status">{info}</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!ready && !confirmedWork ? (
          <p className="technician-card" role="status">A aguardar os trabalhos e o catálogo da central.</p>
        ) : work ? (
          <ActiveWork key={work.id} work={work} device={device} tasks={state.tasks}
            alerts={state.alerts} telemetry={state.telemetry ?? []} pending={!!pending} onAction={action}
            contactMissingMinutes={state.contactMissingMinutes ?? 11} />
        ) : (
          <WorkSetup tasks={state.tasks} pending={!!pending} onStart={(body) => submit("work/start", body)} />
        )}
      </main>
    </div>
  );
}
function IncidentList({ alerts, state, send, busy }) {
  const [outcomes, setOutcomes] = useState({});
  return (
    <>
      {alerts.map((a) => {
        const s = state.sessions.find((s) => s.id === a.sessionId),
          tech = state.technicians.find((t) => t.deviceId === a.deviceId);
        return (
          <article className="incident" key={a.id}>
            <div className="panel-head">
              <div>
                <h2>
                  {faultLabels[a.kind]} · {tech?.name ?? a.deviceId}
                </h2>
                <p>
                  {date(a.createdAt)} · {a.deviceId} ·{" "}
                  {state.devices.find((d) => d.id === a.deviceId)?.source ===
                  "real"
                    ? "Real"
                    : "Simulado"}
                </p>
              </div>
              <Badge danger={a.status === "emergency"}>
                {statuses[a.status]}
              </Badge>
            </div>
            <div className="form-stack">
              <p>
                {s
                  ? s.site +
                    " · " +
                    taskName(state.tasks, a.task ?? s.task)
                  : "Sem sessão de trabalho associada"}
              </p>
              {a.devEui && <p>DevEUI no incidente: {a.devEui}</p>}
              <PositionDetails
                position={a.location}
                referenceTime={a.createdAt}
                label="Posição registada no incidente"
              />
              <IncidentDroneDispatch alert={a} />
              {a.deadlineAt && (
                <p>
                  Prazo do pedido: {date(a.deadlineAt)} · Resposta:{" "}
                  {date(a.responseAt)}
                </p>
              )}
              {state.deviceRequests.some(
                (r) =>
                  r.incidentId === a.id && r.delivery === "pending-adapter",
              ) && (
                <p className="orange">
                  Pedido ao dispositivo real pendente do adaptador de downlink;
                  entrega ainda não confirmada.
                </p>
              )}
              {a.outcome ? (
                <p>Resultado: {a.outcome}</p>
              ) : (
                <div className="actions">
                  <button
                    disabled={a.acknowledged || busy}
                    onClick={() => send("alerts/" + a.id + "/ack", {})}
                  >
                    {a.acknowledged
                      ? "Assumido por " + a.acknowledgedBy
                      : "Assumir acompanhamento"}
                  </button>
                  <input
                    aria-label="Resultado do incidente"
                    placeholder="Registar resultado para encerrar…"
                    value={outcomes[a.id] ?? ""}
                    onChange={(e) =>
                      setOutcomes({ ...outcomes, [a.id]: e.target.value })
                    }
                    maxLength={1000}
                  />
                  <button
                    disabled={
                      !a.acknowledged ||
                      busy ||
                      (outcomes[a.id]?.trim().length ?? 0) < 5
                    }
                    onClick={() =>
                      send("alerts/" + a.id + "/close", {
                        outcome: outcomes[a.id],
                      })
                    }
                  >
                    Encerrar incidente
                  </button>
                </div>
              )}
              <details>
                <summary>Histórico do incidente</summary>
                {a.events.map((e) => (
                  <p key={e.id}>
                    {date(e.at)} · {e.detail}
                  </p>
                ))}
              </details>
            </div>
          </article>
        );
      })}
      {!alerts.length && (
        <p className="empty">Sem incidentes para apresentar.</p>
      )}
    </>
  );
}
const tabs = [
  ["Visão geral", LayoutDashboard],
  ["Técnicos", Users],
  ["Trabalhos", ClipboardList],
  ["Dispositivos", Radio],
  ["Monitorização", Activity],
  ["Alertas", Bell],
  ["Histórico", History],
  ["Simulador", FlaskConical],
  ["Drone", Radio],
  ["Perfis e hardware", Settings],
];
function Office({ user, onLogout }) {
  const { state, connected } = useRealtime(),
    [page, setPage] = useState("Visão geral"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState([]),
    [chosen, setChosen] = useState([]),
    [deviceId, setDeviceId] = useState(""),
    [task, setTask] = useState("height"),
    [sound, setSound] = useState(false);
  const audio = useRef(null),
    seen = useRef(new Set());
  const active = state.alerts.filter((a) => !a.resolvedAt),
    works = state.sessions.filter((s) => !s.endedAt),
    current = state.devices.find((d) => d.id === deviceId) ?? state.devices[0];
  function beep() {
    const ctx = audio.current;
    if (!ctx || ctx.state !== "running") return;
    const oscillator = ctx.createOscillator(),
      gain = ctx.createGain();
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.frequency.value = 880;
    gain.gain.value = 0.08;
    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.25);
  }
  useEffect(() => {
    const signatures = active.map((a) => a.id + ":" + a.status);
    if (sound && signatures.some((s) => !seen.current.has(s))) beep();
    seen.current = new Set(signatures);
  }, [state.alerts, sound]);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );
  async function send(path, body) {
    setBusy(true);
    setError("");
    try {
      await api(path, body);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function sessionsTable(list = state.sessions) {
    return (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Técnico / local</th>
              <th>Tarefa</th>
              <th>Horário</th>
              <th>Localização disponível</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>
                    {
                      state.technicians.find((t) => t.id === s.technicianId)
                        ?.name
                    }
                  </strong>
                  <small>{s.site}</small>
                  <Badge>{s.endedAt ? "Terminada" : "Em curso"}</Badge>
                </td>
                <td>{taskName(state.tasks, s.task)}</td>
                <td>
                  {date(s.startedAt)}
                  <small>Fim previsto: {date(s.expectedEndAt)}</small>
                  <small>Sincronização: {date(s.lastMobileSyncAt)}</small>
                </td>
                <td>
                  {s.endedAt ? (
                    <PositionDetails
                      position={s.endPosition}
                      referenceTime={s.endedAt}
                      label="Posição ao terminar"
                    />
                  ) : (
                    <DeviceLocation
                      device={state.devices.find((d) => d.id === s.deviceId)}
                    />
                  )}
                  <details>
                    <summary>Histórico</summary>
                    {s.events.map((e) => (
                      <small key={e.id}>
                        {date(e.at)} · {e.detail}
                      </small>
                    ))}
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && (
          <p className="empty">
            Ainda não existem sessões. O técnico inicia no telemóvel; usa o
            simulador para criar sessões fictícias.
          </p>
        )}
      </div>
    );
  }
  function devicesTable() {
    return (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Dispositivo</th>
              <th>Técnico</th>
              <th>Origem</th>
              <th>Identidade LoRaWAN</th>
              <th>Comunicação</th>
              <th>Bateria</th>
              <th>Último contacto</th>
              <th>GPS do dispositivo</th>
            </tr>
          </thead>
          <tbody>
            {state.devices.map((d) => (
              <tr
                key={d.id}
                onClick={() => {
                  setDeviceId(d.id);
                  setPage("Monitorização");
                }}
              >
                <td>
                  {d.name}
                  <small>{d.id}</small>
                </td>
                <td>
                  {state.technicians.find((t) => t.deviceId === d.id)?.name ??
                    "Não atribuído"}
                </td>
                <td>{d.source === "real" ? "Real" : "Simulado"}</td>
                <td>
                  <DeviceIdentity device={d} send={send} busy={busy} />
                </td>
                <td>
                  <Badge
                    danger={
                      !d.lastSeen || Date.now() - Date.parse(d.lastSeen) > 60000
                    }
                  >
                    {!d.lastSeen
                      ? "A aguardar"
                      : Date.now() - Date.parse(d.lastSeen) > 60000
                        ? "Sem comunicação"
                        : "Recente"}
                  </Badge>
                </td>
                <td>{d.latest?.battery ?? "—"}%</td>
                <td>{date(d.lastSeen)}</td>
                <td>
                  <DeviceLocation device={d} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  function chart() {
    const readings = state.telemetry
      .filter((t) => t.deviceId === current?.id)
      .slice(-40)
      .map((t) => ({
        ...t,
        label: new Date(t.timestamp).toLocaleTimeString("pt-PT"),
      }));
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Sinal cardíaco · frequência calculada</h2>
            <p>
              Qualidade: {current?.latest?.heartRateQuality ?? "Sem leitura"} ·
              sem traçado ECG transmitido nesta versão
            </p>
          </div>
          <CustomSelect
            aria-label="Escolher dispositivo"
            value={current?.id ?? ""}
            onChange={(e) => setDeviceId(e.target.value)}
          >
            {state.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </CustomSelect>
        </div>
        <div className="chart">
          {readings.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={readings}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="label"
                  minTickGap={60}
                  stroke="#8794a8"
                  fontSize={10}
                />
                <YAxis domain={[40, 200]} stroke="#8794a8" fontSize={10} />
                <Tooltip
                  contentStyle={{
                    background: "var(--panel)",
                    border: "1px solid var(--line)",
                  }}
                />
                <Area
                  dataKey="heartRate"
                  name="bpm"
                  stroke="#40d4ad"
                  fill="#40d4ad22"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <p className="empty">A aguardar leituras deste dispositivo.</p>
          )}
        </div>
        <div className="panel-head">
          <p>
            Imobilidade: {current?.latest?.immobileSeconds ?? "—"} s · RSSI:{" "}
            {current?.latest?.rssi ?? "—"} dBm
            <br />
            Aceleração (g):{" "}
            {current?.latest?.acceleration
              ? Object.values(current.latest.acceleration).join(" / ")
              : "Sem leitura"}
          </p>
        </div>
      </section>
    );
  }
  return (
    <div className="shell">
      <AlertModal state={state} onOpen={() => setPage("Alertas")} />
      <aside>
        <div className="brand">
          <BrandMark />
          <span>
            LoRa <b>Guardian</b>
            <small>TRABALHO ISOLADO</small>
          </span>
        </div>
        <nav>
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              className={"nav " + (page === name ? "active" : "")}
              onClick={() => setPage(name)}
            >
              <Icon size={18} />
              {name}
              {name === "Alertas" && !!active.length && (
                <span className="count">{active.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="gateway">
            <strong>SenseCAP M2 · EU868</strong>
            <small>Integração real por configurar</small>
            <small>LILYGO · SEN0213 · ADXL335</small>
          </div>
          <button onClick={onLogout}>
            <LogOut size={14} /> Sair
          </button>
        </div>
      </aside>
      <main>
        <header>
          <span className="breadcrumb">Operações / {page}</span>
          <div className="header-actions">
            <span className={"live " + (connected ? "" : "disconnected")}>
              {connected ? "● Em tempo real" : "● A reconectar"}
            </span>
            <button
              onClick={() => {
                if (!sound) {
                  audio.current ??= new AudioContext();
                  void audio.current.resume().then(beep);
                }
                setSound(!sound);
              }}
            >
              {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
              <span className="sr-only">
                {sound ? "Desativar som" : "Ativar som dos alertas"}
              </span>
            </button>
            <Theme />
            <button className="mobile-logout" onClick={onLogout}>
              Sair
            </button>
          </div>
        </header>
        <div className="content">
          <div className="title-row">
            <div>
              <div className="eyebrow">
                CENTRO DE ACOMPANHAMENTO · {user.name}
              </div>
              <h1>{page}</h1>
              <p>Técnicos, contexto de trabalho e resposta a incidentes.</p>
            </div>
          </div>
          <div className="environment">
            <FlaskConical size={17} />
            <span>
              {state.storage === "memory"
                ? "Demonstração em memória"
                : "PostgreSQL"}{" "}
              · regras por tarefa ainda por calibrar · montagem no corpo por
              definir
            </span>
          </div>
          {error && (
            <div role="alert" className="error">
              {error}
              <button onClick={() => setError("")}>Fechar</button>
            </div>
          )}
          {(page === "Visão geral" || page === "Drone") && <DronePanel />}
          {(page === "Visão geral" || page === "Drone") && <GpsDronePanel drones={state.gpsDrones} connected={connected} />}
          {page === "Visão geral" && (
            <>
              <div className="stats">
                {[
                  ["Técnicos registados", state.technicians.length],
                  ["Trabalhos em curso", works.length],
                  ["Incidentes abertos", active.length],
                  [
                    "Emergências",
                    active.filter((a) => a.status === "emergency").length,
                  ],
                ].map(([label, n]) => (
                  <section className="stat" key={label}>
                    <div>{label}</div>
                    <strong>{n}</strong>
                  </section>
                ))}
              </div>
              <DeviceMap
                state={state}
                onSelect={(id) => {
                  setDeviceId(id);
                  setPage("Monitorização");
                }}
              />
              <section className="panel">
                <div className="panel-head">
                  <h2>Quem está a trabalhar e onde</h2>
                </div>
                {sessionsTable(works)}
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>Incidentes a acompanhar</h2>
                </div>
                <IncidentList
                  alerts={active.slice(0, 5)}
                  state={state}
                  send={send}
                  busy={busy}
                />
              </section>
            </>
          )}
          {page === "Técnicos" && (
            <section className="panel">
              <div className="panel-head">
                <h2>Contas individuais e dispositivos atribuídos</h2>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Técnico</th>
                      <th>Conta</th>
                      <th>Dispositivo</th>
                      <th>Trabalho</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.technicians.map((t) => (
                      <tr key={t.id}>
                        <td>{t.name}</td>
                        <td>{t.email}</td>
                        <td>
                          <TechnicianDevice
                            technician={t}
                            technicians={state.technicians}
                            devices={state.devices}
                            send={send}
                            busy={busy}
                          />
                        </td>
                        <td>
                          {works.find((s) => s.technicianId === t.id)?.site ??
                            "Sem sessão ativa"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="panel-head">
                <p>
                  Contas de demonstração pré-registadas. Associa cada técnico ao
                  protótipo utilizado. Durante um trabalho ativo, as associações
                  ficam bloqueadas.
                </p>
              </div>
            </section>
          )}
          {(page === "Trabalhos" || page === "Histórico") && (
            <section className="panel">
              <div className="panel-head">
                <h2>Sessões e alterações de tarefa</h2>
              </div>
              {sessionsTable()}
            </section>
          )}
          {page === "Dispositivos" && (
            <section className="panel">
              <div className="panel-head">
                <h2>Dispositivos reais e simulados</h2>
              </div>
              {devicesTable()}
              <DeviceRegistration send={send} busy={busy} />
            </section>
          )}
          {page === "Monitorização" && (
            <>
              {chart()}
              <DeviceMap
                key={current?.id ?? "empty"}
                state={state}
                deviceId={current?.id}
              />
              <section className="panel">
                <div className="panel-head">
                  <h2>Localização do dispositivo</h2>
                </div>
                <div className="form-stack">
                  <DeviceLocation device={current} />
                </div>
              </section>
            </>
          )}
          {(page === "Alertas" || page === "Histórico") && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>
                    {page === "Alertas"
                      ? "Incidentes abertos"
                      : "Histórico de incidentes"}
                  </h2>
                  <p>
                    Resposta do técnico e recuperação dos sinais mantêm o
                    incidente para avaliação do operador.
                  </p>
                </div>
              </div>
              <IncidentList
                alerts={page === "Alertas" ? active : state.alerts}
                state={state}
                send={send}
                busy={busy}
              />
            </section>
          )}
          {page === "Simulador" && (
            <>
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Simulador de técnicos e incidentes</h2>
                    <p>
                      Um dispositivo real aguarda hardware; os restantes
                      permitem testar cenários independentes.
                    </p>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() =>
                      send("simulator/running", { running: !state.running })
                    }
                  >
                    {state.running ? "Pausar leituras" : "Retomar leituras"}
                  </button>
                </div>
                <div className="sim-grid">
                  <div>
                    <h3>1 · Dispositivos e sessões fictícias</h3>
                    <TaskSelect tasks={state.tasks} value={task} onChange={setTask} aria-label="Tipo de trabalho" />
                    {state.devices
                      .filter((d) => d.source === "simulated")
                      .map((d) => (
                        <div className="check-row" key={d.id}>
                          <input
                            aria-label={"Selecionar " + d.id}
                            type="checkbox"
                            checked={selected.includes(d.id)}
                            onChange={() =>
                              setSelected((s) =>
                                s.includes(d.id)
                                  ? s.filter((x) => x !== d.id)
                                  : [...s, d.id],
                              )
                            }
                          />
                          <div>
                            <strong>
                              {state.technicians.find(
                                (t) => t.deviceId === d.id,
                              )?.name ?? d.name}
                            </strong>
                            <small>{d.id}</small>
                            <small>
                              {d.faults
                                .map((f) => faultLabels[f])
                                .join(" + ") || "Sinais normais"}
                            </small>
                            <div className="actions">
                              <button
                                disabled={
                                  busy ||
                                  works.some((s) => s.deviceId === d.id) ||
                                  !state.technicians.some(
                                    (t) => t.deviceId === d.id,
                                  )
                                }
                                onClick={() =>
                                  send("simulator/" + d.id + "/start", {
                                    operationId: crypto.randomUUID(),
                                    task,
                                    site: "Zona de ensaio controlada",
                                    durationMinutes: 1,
                                  })
                                }
                              >
                                Iniciar sessão de 1 min
                              </button>
                              <button
                                disabled={busy}
                                onClick={() =>
                                  send("simulator/" + d.id + "/confirm", {})
                                }
                              >
                                Simular botão Estou bem
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                  <div>
                    <h3>2 · Falhas simultâneas</h3>
                    {faults.map((f) => (
                      <label className="check-row" key={f}>
                        <input
                          type="checkbox"
                          checked={chosen.includes(f)}
                          onChange={() =>
                            setChosen((s) =>
                              s.includes(f)
                                ? s.filter((x) => x !== f)
                                : [...s, f],
                            )
                          }
                        />
                        {faultLabels[f]}
                      </label>
                    ))}
                    <button
                      className="primary"
                      disabled={busy || !selected.length || !state.running}
                      onClick={() =>
                        send("simulator/scenario", {
                          deviceIds: selected,
                          faults: chosen,
                        })
                      }
                    >
                      Aplicar aos {selected.length} selecionados
                    </button>
                    <p>
                      Sem falhas selecionadas, repõe os sinais normais. Os
                      incidentes continuam abertos. Inicia uma sessão para
                      testar queda, imobilidade, duração e perfil cardíaco.
                    </p>
                    <p>
                      Pausar suspende apenas leituras simuladas. Os prazos de
                      confirmação e de trabalho continuam a decorrer.
                    </p>
                  </div>
                </div>
              </section>
            </>
          )}
          {page === "Perfis e hardware" && (
            <>
              <section className="panel">
                <div className="panel-head">
                  <h2>Perfis de demonstração</h2>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Tarefa</th>
                        <th>Imobilidade</th>
                        <th>Confirmação</th>
                        <th>Limite cardíaco experimental</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(profiles).map(([id, p]) => (
                        <tr key={id}>
                          <td>{taskName(state.tasks, id)}</td>
                          <td>{p.inactivitySeconds} s</td>
                          <td>{p.confirmationSeconds} s</td>
                          <td>{p.heartRateLimit} bpm · apenas sinal válido</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="form-stack">
                  <p>
                    Parâmetros explícitos, não ajustados automaticamente. Exigem
                    calibração após definir a posição do dispositivo. A deteção
                    de possível queda é um evento normalizado do firmware ou
                    simulador; não é inferida só pela aceleração instantânea.
                  </p>
                </div>
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>Hardware acordado</h2>
                </div>
                <div className="form-stack">
                  <p>
                    LILYGO LoRa v1.3 · ESP32 · SX1276 868 MHz · OLED
                    <br />
                    ADXL335: aceleração nos eixos X/Y/Z; sem medição de
                    altitude.
                    <br />
                    DFRobot SEN0213: ECG analógico; frequência calculada e
                    qualidade a validar no firmware.
                    <br />
                    Botões SOS e Estou bem; buzzer e LED. Sem motor de vibração
                    previsto.
                    <br />
                    GPS u-blox NEO-M8N-0-10: dados normalizados preparados;
                    firmware por integrar.
                  </p>
                  <h2>Drone Tello · investigação separada</h2>
                  <p>
                    Objetivo: percurso autónomo para um destino previamente
                    definido, em espaço controlado. Modelo/SDK, posicionamento e
                    percurso ainda por validar. Não existe comando de voo nem
                    ligação automática aos incidentes nesta versão.
                  </p>
                  <h2>Localização e comunicação</h2>
                  <p>
                    GPS u-blox NEO-M8N-0-10 no dispositivo, com modelo/pinagem a
                    confirmar na integração. Última posição válida, hora,
                    precisão quando fornecida e estado sem fix. A localização
                    provém exclusivamente do GPS do dispositivo; o local escrito
                    mantém-se como referência. Ausência de fix GPS não significa
                    perda de comunicação. Perda de acompanhamento após 60 s
                    durante trabalho ativo, a ajustar ao intervalo real de
                    uplink. Pedidos de confirmação reais ficam pendentes até
                    existir o adaptador de downlink ou lógica local no firmware.
                  </p>
                </div>
              </section>
            </>
          )}
          <footer>
            LoRa Guardian<span>Protótipo académico · Sistemas Embebidos</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
function Application() {
  const [user, setUser] = useState(null),
    [sessionStatus, setSessionStatus] = useState("checking");
  useEffect(() => {
    const revoke = () => {
      if (user?.technicianId) localStorage.removeItem("guardian-pending-" + user.technicianId);
      setUser(null);
      setSessionStatus("ready");
    };
    window.addEventListener("guardian-session-revoked", revoke);
    return () => window.removeEventListener("guardian-session-revoked", revoke);
  }, [user]);
  useEffect(() => {
    api("auth/me", undefined, { signal: AbortSignal.timeout(10000) }).then(
      (currentUser) => {
        setUser(currentUser);
        setSessionStatus("ready");
      },
      (error) => setSessionStatus(error.status === 401 ? "ready" : "unavailable"),
    );
  }, []);
  async function logout() {
    try {
      await api("auth/logout", {});
      setSessionStatus("ready");
      setUser(null);
    } catch {
      window.alert(
        "Não foi possível terminar a sessão. Verifica a ligação e tenta novamente.",
      );
    }
  }
  if (!user) return <Login onLogin={setUser} sessionStatus={sessionStatus} themeControl={<Theme />} />;
  return user.role === "operator" ? (
    <WearableDashboard key={user.id} user={user} onLogout={logout} themeControl={<Theme />} />
  ) : (
    <Mobile key={user.id} user={user} onLogout={logout} />
  );
}
createRoot(document.getElementById("root")).render(<Application />);
