import { useEffect, useId, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { date } from "./client.js";
import { SourceBadge } from "./SourceBadge.jsx";
import { TtnDiagnostics, TtnMqttLog } from "./TtnDiagnostics.jsx";

export function OperatorDevices({
  devices, mode, contactMinutes, lastFor, contactStatus, busy, onAction, ttnDiagnostics,
}) {
  const dialog = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const [modal, setModal] = useState(null);
  const [modalError, setModalError] = useState("");
  const [view, setView] = useState("devices");
  const [registrationSource, setRegistrationSource] = useState("real");
  const registering = modal === "registration";
  const registeringReal = registrationSource === "real";

  useEffect(() => {
    if (modal && !dialog.current.open) dialog.current.showModal();
  }, [modal]);

  function openModal(next) {
    setModalError("");
    if (next === "registration") setRegistrationSource(mode === "simulated" ? "simulated" : "real");
    setModal(next);
  }

  function closeModal() {
    dialog.current?.close();
    setModal(null);
  }

  async function saveIdentity(event, id) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ttnDeviceId = data.get("ttnDeviceId");
    if (await onAction(`devices/${id}/identity`, {
      devEui: data.get("devEui"),
      ...(ttnDeviceId ? { ttnDeviceId } : {}),
    })) form.reset();
  }
  async function saveModal(event) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const path = registering ? "devices" : "settings/contact";
    const payload = registering ? {
      id: data.get("id"), name: data.get("name"), source: registrationSource,
      ...(registeringReal ? { devEui: data.get("devEui") } : {}),
    } : { minutes: Number(data.get("minutes")) };
    setModalError("");
    if (await onAction(path, payload, setModalError)) closeModal();
  }

  const showLog = mode !== "simulated" && view === "mqtt";
  const views = mode !== "simulated" && <div className="operator-mode operator-device-views" role="group" aria-label="Vistas dos dispositivos">
    <button type="button" aria-pressed={!showLog} onClick={() => setView("devices")}>Wearables</button>
    <button type="button" aria-pressed={showLog} onClick={() => setView("mqtt")}>Log MQTT</button>
  </div>;

  if (showLog) return <>{views}<TtnMqttLog diagnostics={ttnDiagnostics} /></>;

  return <>
    {views}
    {mode !== "simulated" && <TtnDiagnostics diagnostics={ttnDiagnostics} />}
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
              <details className="operator-details">
                <summary>Configurar identidade na TTN</summary>
                <form className="operator-form" onSubmit={(event) => saveIdentity(event, device.id)}>
                  <label>DevEUI <input name="devEui" placeholder="16 dígitos hexadecimais" required /></label>
                  <label>ID do dispositivo na TTN <input name="ttnDeviceId" defaultValue={device.ttnDeviceId ?? ""} placeholder="Ex. wearable-01" pattern="[a-z0-9][a-z0-9-]{1,34}[a-z0-9]" /></label>
                  <button disabled={busy}>Guardar identidade</button>
                </form>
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
        if (!busy) closeModal();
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
              <select value={registrationSource} onChange={(event) => setRegistrationSource(event.target.value)}>
                <option value="real">Real</option>
                <option value="simulated">Simulação</option>
              </select>
            </label>}
            <label>ID interno <input name="id" pattern="[a-zA-Z0-9\-]{1,64}" required /></label>
            <label>Nome do dispositivo <input name="name" required maxLength={80} /></label>
            {registeringReal && <label>DevEUI <input name="devEui" placeholder="16 dígitos hexadecimais" required /></label>}
          </> : <label>Prazo do aviso de contacto em falta (minutos)
            <input type="number" name="minutes" min="6" max="1440" defaultValue={contactMinutes} required />
          </label>}
          {modalError && <p className="operator-notice" data-error="true" role="alert">{modalError}</p>}
          <div className="operator-buttons operator-device-dialog-actions">
            <button type="button" onClick={closeModal} disabled={busy}>Cancelar</button>
            <button className="primary" disabled={busy}>
              {busy ? "A guardar…" : registering ? "Registar dispositivo" : "Guardar prazo"}
            </button>
          </div>
        </form>
      </>}
    </dialog>
  </>;
}
