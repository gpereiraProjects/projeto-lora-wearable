import { useId, useRef, useState } from "react";
import { api } from "./client.js";

export function OperatorTechnicians({ technicians }) {
  const dialog = useRef(null);
  const titleId = useId();
  const passwordHintId = useId();
  const [created, setCreated] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const records = new Map(created.map((technician) => [technician.id, technician]));
  for (const technician of technicians) {
    if (!technician.simulationRunId) records.set(technician.id, technician);
  }
  const accounts = [...records.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-PT"));

  function openForm() {
    setError("");
    setNotice("");
    dialog.current.showModal();
  }

  async function createTechnician(event) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = form.elements;
    const name = fields.namedItem("name").value.trim();
    const emailInput = fields.namedItem("email");
    const email = emailInput.value.trim();
    const password = fields.namedItem("password").value;
    const confirmation = fields.namedItem("confirmation").value;
    const checks = [
      ["name", !name, "Indica o nome do técnico."],
      ["email", !email || emailInput.validity.typeMismatch, "Indica um email válido."],
      ["password", password.length < 12, "Usa uma palavra-passe com pelo menos 12 caracteres."],
      ["confirmation", confirmation !== password, "As palavras-passe têm de coincidir."],
    ];
    const invalid = checks.find(([, fails]) => fails);
    if (invalid) {
      const [field, , message] = invalid;
      setError(message);
      fields.namedItem(field).focus();
      return;
    }

    setError("");
    setSaving(true);
    try {
      const technician = await api("technicians", { name, email, password });
      setCreated((current) => [...current, technician]);
      setNotice(`Conta de ${technician.name} criada. O técnico já pode iniciar sessão.`);
      dialog.current.close();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return <>
    <section className="panel wearable-panel">
      <div className="operator-panel-heading">
        <h2>Técnicos registados</h2>
        <button type="button" className="primary" aria-haspopup="dialog" onClick={openForm}>+ Técnico</button>
      </div>
      {notice && <p className="operator-notice" role="status">{notice}</p>}
      {accounts.length ? <ul className="operator-technician-list" role="list">
        {accounts.map((technician) => <li className="wearable-row" key={technician.id}>
          <strong>{technician.name}</strong>
          <small>{technician.email}</small>
        </li>)}
      </ul> : <p className="operator-empty">Ainda não há técnicos registados.</p>}
    </section>
    <dialog
      className="operator-device-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => { if (saving) event.preventDefault(); }}
      onClose={(event) => event.currentTarget.querySelector("form").reset()}
    >
      <div className="operator-device-dialog-heading"><h2 id={titleId}>Criar conta de técnico</h2></div>
      <form className="operator-device-dialog-form" noValidate onSubmit={createTechnician}>
        <label>Nome <input name="name" autoComplete="section-technician name" maxLength={120} required autoFocus /></label>
        <label>Email <input name="email" type="email" autoComplete="section-technician username" maxLength={120} required /></label>
        <label>Palavra-passe
          <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required aria-describedby={passwordHintId} />
          <small id={passwordHintId}>Pelo menos 12 caracteres.</small>
        </label>
        <label>Confirmar palavra-passe
          <input name="confirmation" type="password" autoComplete="new-password" maxLength={200} required />
        </label>
        {error && <p className="operator-notice" data-error="true" role="alert">{error}</p>}
        <div className="operator-buttons operator-device-dialog-actions">
          <button type="button" disabled={saving} onClick={() => dialog.current.close()}>Cancelar</button>
          <button className="primary" disabled={saving}>{saving ? "A criar conta…" : "Criar conta"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
