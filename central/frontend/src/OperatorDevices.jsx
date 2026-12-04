import { useEffect, useId, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { date } from "./client.js";
import { SourceBadge } from "./SourceBadge.jsx";
import { TtnDiagnostics, TtnMqttLog } from "./TtnDiagnostics.jsx";
import { normalizeDevEui } from "./devEui.js";
import { OperatorActionFeedback } from "./OperatorActionFeedback.jsx";
import { identityAction } from "./ttnIdentity.js";

export function OperatorDevices({
  devices, mode, contactMinutes, lastFor, contactStatus, busyFor, statusFor, onAction, ttnDiagnostics,
}) {
  const dialog = useRef(null);
  const identityField = useRef(null);
  const pendingDevEui = useRef("");
  const titleId = useId();
  const identityHelpId = useId();
  const registrationHelpId = useId();
  const descriptionId = useId();
  const [modal, setModal] = useState(null);
  const [modalDevEuiError, setModalDevEuiError] = useState("");
  const [modalSubmitted, setModalSubmitted] = useState(false);
  const [identityErrors, setIdentityErrors] = useState({});
  const [view, setView] = useState("devices");
  const [identityTarget, setIdentityTarget] = useState(null);
  const [registrationSource, setRegistrationSource] = useState("real");
  const registering = modal === "registration";
  const registeringReal = registrationSource === "real";
  const modalPath = registering ? "devices" : "settings/contact";
  const modalBusy = busyFor(modalPath);

  useEffect(() => {
    if (modal && !dialog.current.open) dialog.current.showModal();
  }, [modal]);

  useEffect(() => {
    if (view !== "devices" || !identityTarget) return;
    if (identityTarget.deviceId) {
      const details = [...document.querySelectorAll("[data-identity-device]")]
        .find((element) => element.dataset.identityDevice === identityTarget.deviceId);
      if (!details) return;
      details.open = true;
      const field = details.querySelector('input[name="devEui"]');
      field.value = identityTarget.devEui || field.value;
      details.scrollIntoView({ block: "center" });
      field.focus();
    } else {
      openModal("registration");
      setRegistrationSource("real");
    }
    setIdentityTarget(null);
  }, [view, identityTarget]);

  useEffect(() => {
    if (modal === "registration" && identityField.current && identityTarget === null && pendingDevEui.current) {
      identityField.current.value = pendingDevEui.current;
      identityField.current.focus();
      pendingDevEui.current = "";
    }
  }, [modal, registrationSource, identityTarget]);

  function openIdentity(uplink) {
    const target = identityAction(uplink, devices);
    if (!target) return;
    pendingDevEui.current = target.deviceId ? "" : target.devEui;
    setIdentityTarget(target);
    setView("devices");
  }

  function openModal(next) {
    setModalDevEuiError("");
    setModalSubmitted(false);
    if (next === "registration") setRegistrationSource(mode === "simulated" ? "simulated" : "real");
    setModal(next);
  }

  function closeModal() {
    dialog.current?.close();
    setModal(null);
  }

  async function saveIdentity(event, id) {
    event.preventDefault();
    const path = `devices/${id}/identity`;
    if (busyFor(path)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const ttnDeviceId = data.get("ttnDeviceId");
    const devEui = normalizeDevEui(data.get("devEui"));
    setIdentityErrors((current) => ({ ...current, [id]: devEui.error }));
    if (devEui.error) { form.elements.namedItem("devEui").focus(); return; }
    form.elements.namedItem("devEui").value = devEui.value;
    if (await onAction(path, {
      devEui: devEui.value,
      ...(ttnDeviceId ? { ttnDeviceId } : {}),
    })) form.reset();
  }
  async function saveModal(event) {
    event.preventDefault();
    if (modalBusy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const devEui = registeringReal && registering ? normalizeDevEui(data.get("devEui")) : null;
    setModalDevEuiError(devEui?.error ?? "");
    if (devEui?.error) { form.elements.namedItem("devEui").focus(); return; }
    if (devEui) form.elements.namedItem("devEui").value = devEui.value;
    const payload = registering ? {
      id: data.get("id"), name: data.get("name"), source: registrationSource,
      ...(registeringReal ? { devEui: devEui.value } : {}),
    } : { minutes: Number(data.get("minutes")) };
    setModalSubmitted(true);
    if (await onAction(modalPath, payload)) closeModal();
  }

  const showLog = mode !== "simulated" && view === "mqtt";
  const views = mode !== "simulated" && <div className="operator-mode operator-device-views" role="group" aria-label="Vistas dos dispositivos">
    <button type="button" aria-pressed={!showLog} onClick={() => setView("devices")}>Wearables</button>
    <button type="button" aria-pressed={showLog} onClick={() => setView("mqtt")}>Log MQTT</button>
  </div>;

  if (showLog) return <>{views}<TtnMqttLog diagnostics={ttnDiagnostics} devices={devices} onIdentityAction={openIdentity} /></>;

  return <>
    {views}
    {mode !== "simulated" && <TtnDiagnostics diagnostics={ttnDiagnostics} devices={devices} onIdentityAction={openIdentity} />}
    <section className="panel wearable-panel">
      <div className="operator-panel-heading operator-devices-heading">
        <div>
          <h2>{mode === "both" ? "Wearables reais e simulados" : mode === "real" ? "Wearables reais" : "Wearables simulados"}</h2>
          <p>Heartbeat previsto a cada <strong>5 minutos</strong>.</p>
        </div>
        <div className="operator-buttons">
          <button type="button" className="operator-settings-button" aria-haspopup="dialog" onClick={() => openModal("settings")}>
            <Settings size={16} aria-hidden="true" />Configurações
          </button>
          <button type="button" className="primary" aria-haspopup="dialog" onClick={() => openModal("registration")}>+ Dispositivo</button>
        </div>
      </div>
      {devices.length ? <div className="operator-device-grid">
        {devices.map((device) => (
          <article className="wearable-card operator-device-card" key={device.id}>
            <div className="wearable-card-heading"><strong>{device.name}</strong><SourceBadge source={device.source} /></div>
            <small>{device.id}</small>
            <p>{contactStatus(device)}<br /><small>Último contacto · {date(lastFor(device.id))}</small></p>
            {device.source === "real" && <>
              <small>DevEUI · {device.devEui ?? "Por associar"}</small>
              <details className="operator-details" data-identity-device={device.id}>
                <summary>Configurar identidade na TTN</summary>
                <form className="operator-form" onSubmit={(event) => saveIdentity(event, device.id)}>
                  <label>DevEUI <input name="devEui" placeholder="16 dígitos hexadecimais"
                    aria-invalid={Boolean(identityErrors[device.id])} aria-describedby={`${identityHelpId}-${device.id}${identityErrors[device.id] ? ` ${titleId}-identity-${device.id}` : ""}`}
                    onChange={() => setIdentityErrors((current) => ({ ...current, [device.id]: "" }))} />
                    <small id={`${identityHelpId}-${device.id}`} className="operator-term-help">Identificador único do wearable na TTN. Encontra-o nos dados do dispositivo; aceita espaços e hífens.</small>
                  </label>
                  <label>ID do dispositivo na TTN <input name="ttnDeviceId" defaultValue={device.ttnDeviceId ?? ""} placeholder="Ex. wearable-01" pattern="[a-z0-9][a-z0-9-]{1,34}[a-z0-9]" /></label>
                  <button disabled={busyFor(`devices/${device.id}/identity`)}>{busyFor(`devices/${device.id}/identity`) ? "A guardar…" : "Guardar identidade"}</button>
                </form>
                {identityErrors[device.id] && <small id={`${titleId}-identity-${device.id}`} className="operator-field-error" role="alert">{identityErrors[device.id]}</small>}
                <OperatorActionFeedback status={statusFor(`devices/${device.id}/identity`)} />
              </details>
            </>}
          </article>
        ))}
      </div> : <p className="operator-empty">Sem dispositivos registados neste modo.</p>}
    </section>
    <dialog
      className="operator-device-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!modalBusy) closeModal();
      }}
    >
      {modal && <>
        <div className="operator-device-dialog-heading">
          <h2 id={titleId}>{registering ? "Registar dispositivo" : "Configurações"}</h2>
          <p id={descriptionId}>{registering
            ? registeringReal ? "Indica o DevEUI do wearable real tal como aparece na consola TTN." : "O dispositivo ficará disponível no filtro Simulação."
            : "A central assinala contacto em falta quando o tempo desde a última mensagem ultrapassa este prazo."}</p>
        </div>
        <form className="operator-device-dialog-form" onSubmit={saveModal}>
          {registering ? <>
            {mode === "both" && <label>Origem do dispositivo
              <select value={registrationSource} onChange={(event) => { setRegistrationSource(event.target.value); setModalDevEuiError(""); }}>
                <option value="real">Real</option>
                <option value="simulated">Simulação</option>
              </select>
            </label>}
            <label>ID interno <input name="id" pattern="[a-zA-Z0-9\-]{1,64}" required /></label>
            <label>Nome do dispositivo <input name="name" required maxLength={80} /></label>
            {registeringReal && <label>DevEUI <input ref={identityField} name="devEui" placeholder="16 dígitos hexadecimais"
              aria-invalid={Boolean(modalDevEuiError)} aria-describedby={`${registrationHelpId}${modalDevEuiError ? ` ${titleId}-dev-eui-error` : ""}`}
              onChange={() => setModalDevEuiError("")} />
              <small id={registrationHelpId} className="operator-term-help">Identificador único do wearable na TTN: 16 dígitos hexadecimais. Podes usar espaços e hífens.</small>
              {modalDevEuiError && <small id={`${titleId}-dev-eui-error`} className="operator-field-error" role="alert">{modalDevEuiError}</small>}
            </label>}
          </> : <label>Prazo do aviso de contacto em falta (minutos)
            <input type="number" name="minutes" min="6" max="1440" defaultValue={contactMinutes} required />
          </label>}
          {modalSubmitted && <OperatorActionFeedback status={statusFor(modalPath)} />}
          <div className="operator-buttons operator-device-dialog-actions">
            <button type="button" onClick={closeModal} disabled={modalBusy}>Cancelar</button>
            <button className="primary" disabled={modalBusy}>
              {modalBusy ? "A guardar…" : registering ? "Registar dispositivo" : "Guardar prazo"}
            </button>
          </div>
        </form>
      </>}
    </dialog>
  </>;
}
