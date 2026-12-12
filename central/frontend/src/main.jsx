import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Sun, Moon, LogOut } from "lucide-react";
import { api, useRealtime, date } from "./services/client.js";
import { WearableDashboard } from "./pages/operator/WearableDashboard.jsx";
import { BrandMark } from "./components/BrandMark.jsx";
import { Login } from "./pages/Login.jsx";
import { ActiveWork, WorkSetup } from "./pages/technician/TechnicianWork.jsx";
import { pendingWorkLabel, pendingWorkState } from "./utils/pendingWork.js";
import "./styles/style.css";
function Theme() {
  const [light, setLight] = useState(
    localStorage.getItem("guardian-theme") !== "dark",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content",
      getComputedStyle(document.documentElement).getPropertyValue("--lg-canvas").trim());
    localStorage.setItem("guardian-theme", light ? "light" : "dark");
  }, [light]);
  return (
    <button
      aria-label="Alternar tema"
      className="icon-button"
      onClick={() => setLight(!light)}
    >
      {light ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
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
    cancelDiscard = useRef(null),
    cancelReapply = useRef(null),
    discardButton = useRef(null),
    reapplyButton = useRef(null),
    pendingHeading = useRef(null);
  queueRef.current = pending;
  useEffect(() => {
    if (confirmDiscard) cancelDiscard.current?.focus();
  }, [confirmDiscard]);
  useEffect(() => {
    if (confirmReapply) cancelReapply.current?.focus();
  }, [confirmReapply]);
  const cancelDiscardReview = () => { setConfirmDiscard(false); discardButton.current?.focus(); };
  const cancelReapplyReview = () => { setConfirmReapply(false); reapplyButton.current?.focus(); };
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
      <a className="skip-link" href="#technician-main">Saltar para o conteúdo</a>
      <header className="technician-header">
        <div className="guardian-wordmark">
          <BrandMark />
          <strong>LoRa Guardian</strong>
        </div>
        <div className="header-actions">
          <Theme />
          <button type="button" className="technician-logout" onClick={onLogout}><LogOut size={16} aria-hidden="true" /> Sair</button>
        </div>
      </header>
      <main id="technician-main" className="technician-main" ref={pendingHeading} tabIndex={-1}>
        <div className="technician-status">
          <strong>Bem-vindo, {user.name}!</strong>
          <p className="technician-connection" data-connected={connected} role="status"><span aria-hidden="true" />{connected ? "Ligação em tempo real ativa" : "Ligação em tempo real indisponível"}</p>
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
              <button ref={reapplyButton} type="button" onClick={() => setConfirmReapply(true)} disabled={syncing || checking}>Reaplicar ao estado atual</button>}
            <button ref={discardButton} type="button" onClick={() => setConfirmDiscard(true)} disabled={syncing || checking}>Descartar ação guardada</button>
          </div>
          {confirmReapply && reviewed?.target && !reviewed.target.endedAt && <div className="technician-pending-confirm" role="group" aria-label="Confirmar reaplicação" onKeyDown={(event) => {
            if (event.key === "Escape") { event.stopPropagation(); cancelReapplyReview(); }
          }}>
            <p>Queres aplicar «{pendingLabel}» à versão {reviewed.target.version} do trabalho em {reviewed.target.site}? A central poderá ter mudado novamente desde a consulta.</p>
            <button type="button" ref={cancelReapply} onClick={cancelReapplyReview}>Manter ação guardada</button>
            <button type="button" className="primary" disabled={syncing || checking} onClick={reapply}>Confirmar reaplicação</button>
          </div>}
          {confirmDiscard && <div className="technician-pending-confirm" role="group" aria-label="Confirmar descarte" onKeyDown={(event) => {
            if (event.key === "Escape") { event.stopPropagation(); cancelDiscardReview(); }
          }}>
            <p>Descartar «{pendingLabel}» deste navegador? Se a central ainda não a registou, esta ação perde-se. Podes verificar o estado na central antes de decidir.</p>
            <button type="button" ref={cancelDiscard} onClick={cancelDiscardReview}>Conservar ação</button>
            <button type="button" className="technician-destructive" disabled={syncing || checking} onClick={() => {
              if (queueRef.current?.body?.operationId !== pending.body?.operationId) return;
              clearPending();
              setError("");
              setInfo("Ação guardada descartada neste navegador. Confirma o estado atual da central antes de registar outra alteração.");
              pendingHeading.current?.focus();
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
