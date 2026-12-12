import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, BellRing, Clock3, MapPin, Radio, Satellite } from "lucide-react";
import { date } from "../../services/client.js";
import { WorkLocationPicker } from "../../components/WorkLocationPicker.jsx";
import { WorkMap } from "../../components/WorkMap.jsx";
import { TaskSelect, WorkSelect } from "../../components/WorkSelect.jsx";
import { SourceBadge } from "../../components/SourceBadge.jsx";
import { formatWorkEnd, revealWorkError, workErrorTarget } from "../../utils/technicianPresentation.js";
import { formatWorkLocation, parseWorkLocation, remainingTime, taskName, wearableAssociation, wearableContact, wearableEcg, workPosition } from "../../utils/work.js";
import "../../styles/TechnicianWork.css";

function WorkFieldError({ id, message }) {
  return message && <p id={id} className="technician-error">{message}</p>;
}

export function WorkSetup({ tasks, pending, onStart }) {
  const [coordinates, setCoordinates] = useState({ latitude: "", longitude: "" });
  const [focusRevision, setFocusRevision] = useState(0);
  const [confirmedPoint, setConfirmedPoint] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [siteName, setSiteName] = useState("");
  const [errors, setErrors] = useState({});
  const location = useRef(null);
  const focusTarget = useRef(null);
  const geoRequest = useRef(0);
  const point = parseWorkLocation(coordinates);

  useEffect(() => () => { geoRequest.current += 1; }, []);

  useEffect(() => {
    revealWorkError(focusTarget.current, window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    focusTarget.current = null;
  }, [errors]);

  function editField(event) {
    const { name } = event.target;
    if (errors[name]) setErrors((current) => ({ ...current, [name]: "" }));
  }

  const chooseCoordinates = useCallback((next, method) => {
    if (method !== "current") { geoRequest.current += 1; setLocating(false); }
    setCoordinates(next);
    setConfirmedPoint(false);
    setGeoError("");
    if (method !== "map" && parseWorkLocation(next)) setFocusRevision((current) => current + 1);
    setErrors((current) => current.location ? { ...current, location: "" } : current);
  }, []);

  function useCurrentLocation() {
    setGeoError("");
    if (!window.isSecureContext) {
      setGeoError("O browser só permite obter a localização em HTTPS ou localhost.");
      return;
    }
    if (!navigator.geolocation) {
      setGeoError("Este browser não disponibiliza geolocalização.");
      return;
    }
    setLocating(true);
    const request = ++geoRequest.current;
    try { navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== geoRequest.current) return;
        setLocating(false);
        if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) {
          setGeoError("O browser não devolveu coordenadas válidas.");
          return;
        }
        chooseCoordinates({ latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) }, "current");
      },
      (error) => {
        if (request !== geoRequest.current) return;
        setLocating(false);
        setGeoError(error.code === 1 ? "O acesso à localização foi bloqueado nas permissões do browser."
          : error.code === 3 ? "A localização demorou demasiado a responder." : "Não foi possível obter a localização atual.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    ); } catch {
      setLocating(false);
      setGeoError("O browser impediu o acesso à localização. Verifica as permissões e tenta novamente.");
    }
  }

  function start(event) {
    event.preventDefault();
    if (pending || !tasks.length) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const task = fields.get("task");
    const duration = form.elements.durationMinutes;
    const durationMinutes = duration.valueAsNumber;
    const site = fields.get("site").trim();
    const deviceSource = fields.get("deviceSource");
    const problems = {};

    if (!tasks.some((option) => option.id === task)) problems.task = "Seleciona um tipo de trabalho.";
    if (!duration.value && !duration.validity.badInput) problems.durationMinutes = "Indica a duração prevista.";
    else if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440)
      problems.durationMinutes = "Indica um número inteiro entre 1 e 1440 minutos.";
    if (!site) problems.site = "Indica o local de trabalho.";
    if (deviceSource !== "real" && deviceSource !== "simulated") problems.deviceSource = "Seleciona a origem do wearable.";
    if (!point) problems.location = "Marca o local no mapa ou introduz coordenadas válidas.";
    else if (!confirmedPoint) problems.location = "Confirma o marcador e as coordenadas antes de iniciar o trabalho.";

    const first = Object.keys(problems)[0];
    if (first) {
      focusTarget.current = workErrorTarget(form, first, location.current, Boolean(point));
      setErrors(problems);
      return;
    }

    setErrors({});
    onStart({
      task,
      site,
      durationMinutes,
      deviceSource,
      occurredAt: new Date().toISOString(),
      plannedLocation: point,
    });
  }

  return (
    <section className="technician-setup" aria-labelledby="work-setup-title">
      <h1 id="work-setup-title">Iniciar trabalho</h1>
      {!tasks.length && <p role="status">A aguardar os tipos de trabalho.</p>}
      <form className="technician-form" noValidate onSubmit={start} onChange={editField}>
        <section className="technician-card" aria-labelledby="work-details-title">
          <h2 id="work-details-title">Dados do trabalho</h2>
          <div className="technician-fields">
            <div className="technician-field">
              <label htmlFor="work-task">Tipo de trabalho</label>
              <TaskSelect id="work-task" tasks={tasks} disabled={!tasks.length || pending} required
                aria-invalid={!!errors.task} aria-describedby={errors.task ? "work-task-error" : undefined} />
              <WorkFieldError id="work-task-error" message={errors.task} />
            </div>
            <div className="technician-field">
              <label htmlFor="work-duration">Duração prevista (minutos)</label>
              <input id="work-duration" name="durationMinutes" type="number" min="1" max="1440" defaultValue="60" required
                aria-invalid={!!errors.durationMinutes} aria-describedby={errors.durationMinutes ? "work-duration-error" : undefined} />
              <WorkFieldError id="work-duration-error" message={errors.durationMinutes} />
            </div>
          </div>
          <div className="technician-field">
            <label htmlFor="work-site">Local de trabalho</label>
            <input id="work-site" name="site" placeholder="Ex.: Poste 12, zona industrial" maxLength={160} required
              onChange={(event) => { setSiteName(event.target.value); setConfirmedPoint(false); }}
              aria-invalid={!!errors.site} aria-describedby={errors.site ? "work-site-error" : undefined} />
            <WorkFieldError id="work-site-error" message={errors.site} />
          </div>
          <div className="technician-field">
            <label htmlFor="work-source">Origem do wearable</label>
            <WorkSelect id="work-source" name="deviceSource" defaultValue="real" required
              aria-invalid={!!errors.deviceSource} aria-describedby={errors.deviceSource ? "work-source-error work-source-help" : "work-source-help"}>
              <option value="real">Real</option>
              <option value="simulated">Simulação</option>
            </WorkSelect>
            <small id="work-source-help">Escolhe «Simulação» para ensaiar sem um equipamento físico.</small>
            <WorkFieldError id="work-source-error" message={errors.deviceSource} />
          </div>
        </section>
        <div className="technician-card" ref={location} tabIndex={-1} role="group" aria-label="Localização do trabalho"
          aria-invalid={!!errors.location}
          aria-describedby={errors.location ? "work-location-error" : undefined}>
          <WorkLocationPicker coordinates={coordinates} point={point} onChange={chooseCoordinates} focusRevision={focusRevision}
            onCurrentLocation={useCurrentLocation} locating={locating} geoError={geoError} site={siteName}
            confirmed={confirmedPoint} confirmationError={Boolean(point && errors.location)}
            onConfirm={(value) => { setConfirmedPoint(value); if (value) setErrors((current) => ({ ...current, location: "" })); }} />
          <WorkFieldError id="work-location-error" message={errors.location} />
        </div>
        <button className="primary technician-submit" disabled={pending || !tasks.length}>Iniciar trabalho</button>
      </form>
    </section>
  );
}

export function ActiveWork({ work, device, tasks, alerts, telemetry = [], pending, onAction, contactMissingMinutes }) {
  const [now, setNow] = useState(Date.now);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const heading = useRef(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const association = wearableAssociation(work, device);
  const { point, label, receivedAt, lastKnown } = workPosition(work, device, now);
  const lastSeen = device?.lastSeen ?? work.associationPosition?.received_at;
  const contact = wearableContact(lastSeen, contactMissingMinutes, now);
  const ecg = wearableEcg(work, telemetry, contactMissingMinutes, now);
  const gps = device?.gpsReport;
  const gpsStatus = gps?.valid === false || gps?.fix === false ? "GPS sem posição válida"
    : !receivedAt ? "A aguardar fix"
    : lastKnown || contact === "missing" ? "GPS sem dados recentes"
    : "GPS disponível";
  const gpsDetail = !work.deviceId ? "A aguardar associação do wearable."
    : !receivedAt ? "Ainda não foi recebida uma posição GPS válida."
    : lastKnown || contact === "missing" ? "A última posição conhecida pode estar desatualizada."
    : `Posição recebida às ${date(receivedAt)}.`;
  const ecgStatus = !work.deviceId || ecg.status === "waiting" ? "A aguardar leitura"
    : ecg.status === "stale" ? "ECG sem leitura recente"
    : ecg.status === "valid" ? "ECG com leitura válida" : "ECG sem leitura válida";
  const ecgDetail = !work.deviceId ? "A aguardar associação do wearable."
    : ecg.status === "waiting" ? "Ainda não foi recebida uma leitura deste trabalho."
    : `${ecg.status === "valid" && ecg.bpm != null ? `${ecg.bpm} BPM · ` : ""}Última leitura às ${date(ecg.receivedAt)}.`;
  const overdue = now >= Date.parse(work.expectedEndAt);
  const emergencies = alerts.filter((alert) => alert.sessionId === work.id && !alert.resolvedAt &&
    (alert.kind === "manual_sos" || alert.kind === "automatic_alarm"));

  return (
    <>
      {emergencies.length > 0 && <section className="technician-card technician-emergency" role="alert" aria-labelledby="technician-active-emergencies">
        <h2 id="technician-active-emergencies" className="technician-emergency-title"><BellRing size={20} aria-hidden="true" />{emergencies.length === 1 ? "Emergência ativa" : "Emergências ativas"}</h2>
        {emergencies.map((alert) => <div className="technician-emergency-item" key={alert.id}>
          <strong>{alert.kind === "manual_sos" ? "SOS manual" : "Emergência automática"}</strong>
          <p>{date(alert.createdAt)} · {alert.acknowledged ? "Acompanhada pelo operador" : "A aguardar acompanhamento do operador"}</p>
        </div>)}
      </section>}
      <section className="technician-card technician-active" aria-labelledby="active-work-title">
        <div className="technician-active-heading">
          <div>
            <h1 id="active-work-title" tabIndex={-1} ref={heading}>Trabalho a decorrer</h1>
            <p><strong>{taskName(tasks, work.task)}</strong> · {work.site}</p>
          </div>
          <div className="technician-work-status">
            <span className={`badge ${overdue ? "work-badge-warning" : "good"}`}>{overdue ? "Em atraso" : "Em curso"}</span>
            <SourceBadge source={work.deviceSource ?? device?.source} />
          </div>
        </div>
        <div className="technician-summary">
          <div className="technician-metric">
            <Clock3 size={19} aria-hidden="true" />
            <div>
              <h2>Tempo restante</h2>
              <strong className="technician-countdown" role="timer" aria-label="Tempo restante">{remainingTime(work.expectedEndAt, now)}</strong>
              <p>{overdue ? "O tempo previsto terminou." : <>Fim previsto: <time dateTime={work.expectedEndAt}>{formatWorkEnd(work.expectedEndAt)}</time></>}</p>
            </div>
          </div>
          <div className="technician-metric" role="status">
            <Radio size={19} aria-hidden="true" />
            <div>
              <h2>{association.label}</h2>
              <p>{association.detail}</p>
            </div>
          </div>
        </div>
      </section>
      <section className="technician-card technician-checks" aria-labelledby="wearable-checks-title">
        <div className="technician-checks-heading">
          <h2 id="wearable-checks-title">Verificação do wearable</h2>
          <p>Estado das comunicações e dos sensores neste trabalho.</p>
        </div>
        <div className="technician-checks-grid">
          <div className="technician-check">
            <Radio size={19} aria-hidden="true" />
            <div>
              <h3>Contacto</h3>
              <strong className={contact === "missing" && work.deviceId ? "technician-check-warning" : ""}>
                {!work.deviceId || contact === "waiting" ? "A aguardar contacto" : contact === "missing" ? "Sem contacto recente" : "Contacto recente"}
              </strong>
              <p>{!work.deviceId ? "A aguardar associação do wearable."
                : lastSeen ? `Último contacto às ${date(lastSeen)}. Limite: ${contactMissingMinutes} min.`
                  : "Ainda não foi recebido um contacto neste trabalho."}</p>
            </div>
          </div>
          <div className="technician-check">
            <Satellite size={19} aria-hidden="true" />
            <div>
              <h3>GPS</h3>
              <strong className={work.deviceId && (lastKnown || gps?.valid === false || contact === "missing") ? "technician-check-warning" : ""}>
                {work.deviceId ? gpsStatus : "A aguardar fix"}
              </strong>
              <p>{gpsDetail}</p>
            </div>
          </div>
          <div className="technician-check">
            <Activity size={19} aria-hidden="true" />
            <div>
              <h3>ECG</h3>
              <strong className={work.deviceId && ["invalid", "stale"].includes(ecg.status) ? "technician-check-warning" : ""}>{ecgStatus}</strong>
              <p>{ecgDetail}</p>
            </div>
          </div>
        </div>
      </section>
      <section className="technician-card technician-position" aria-label="Localização do trabalho ativo">
        <h2><MapPin size={18} aria-hidden="true" /> {label}</h2>
        {point ? (
          <>
            <p><span className="lg-data">{formatWorkLocation(point)}</span>{receivedAt ? ` · Recebida às ${date(receivedAt)}` : ""}</p>
            {lastKnown && <p>Última posição conhecida, sem confirmação de uma posição atual.</p>}
            <WorkMap point={point} label={label + " no mapa"} />
          </>
        ) : <p>Este trabalho ainda está sem posição no mapa.</p>}
      </section>
      <section className="technician-card" aria-labelledby="work-actions-title">
        <h2 id="work-actions-title">Gestão do trabalho</h2>
        <div className="technician-field technician-task-change">
          <label htmlFor="work-task-change">Mudar tipo de trabalho</label>
          <TaskSelect id="work-task-change" tasks={tasks} value={work.task} disabled={pending}
            onChange={(task) => onAction("task", { task })} />
        </div>
        <div className="technician-active-actions" role="group" aria-label="Ações do trabalho">
          <button disabled={pending} onClick={() => onAction("extend", { minutes: 30 })}>Prolongar 30 minutos</button>
          <button className="technician-destructive" disabled={pending} aria-expanded={confirmFinish} aria-controls={confirmFinish ? "work-finish-confirmation" : undefined} onClick={() => setConfirmFinish(true)}>Terminar trabalho</button>
        </div>
        {confirmFinish && (
          <div id="work-finish-confirmation" className="technician-confirm" role="group" aria-label="Confirmação do fim do trabalho">
            <p>Queres terminar este trabalho?</p>
            <button onClick={() => setConfirmFinish(false)}>Continuar trabalho</button>
            <button className="technician-destructive" disabled={pending} onClick={() => {
              setConfirmFinish(false);
              onAction("finish");
            }}>Confirmar fim</button>
          </div>
        )}
        {work.events?.length > 0 && <details className="technician-history">
          <summary>Histórico da sessão</summary>
          {work.events.map((event) => <p key={event.id}>{date(event.at)} · {event.detail}</p>)}
        </details>}
      </section>
      {emergencies.length === 0 && <section className="technician-card" aria-labelledby="technician-emergencies">
        <h2 id="technician-emergencies">Emergências do wearable</h2>
        <p>Sem emergências ativas neste trabalho.</p>
      </section>}
    </>
  );
}
