import { useState } from "react";
import { date } from "./client.js";
import { formatWorkLocation, taskName, wearableAssociation } from "./work.js";
import { SourceBadge } from "./SourceBadge.jsx";

export function WearableWorkPanel({ sessions, technicians, devices, tasks, now, ended = false }) {
  const visible = sessions.filter((work) => Boolean(work.endedAt) === ended)
    .sort((a, b) => ended ? Date.parse(b.endedAt) - Date.parse(a.endedAt) : Date.parse(a.expectedEndAt) - Date.parse(b.expectedEndAt));

  return (
    <section className="panel wearable-panel">
      <h2>{ended ? "Trabalhos terminados" : "Trabalhos em curso"}</h2>
      {!visible.length && <p>{ended ? "Sem trabalhos terminados para este filtro." : "Sem trabalhos em curso para este filtro."}</p>}
      {visible.length > 0 && (
        <div className="wearable-grid">
          {visible.map((work) => {
            const technician = technicians.get(work.technicianId);
            const device = devices.get(work.deviceId);
            const association = wearableAssociation(work, device);
            return (
              <article className="wearable-card" key={work.id}>
                <div className="wearable-card-heading">
                  <strong>{technician?.name ?? work.technicianId}</strong>
                  <SourceBadge source={work.deviceSource ?? device?.source} />
                  {!ended && Date.parse(work.expectedEndAt) <= now && <span className="badge work-badge-warning">Em atraso</span>}
                </div>
                <small>{taskName(tasks, work.task)} · {work.site}</small>
                {work.plannedLocation && <small>Ponto marcado: {formatWorkLocation(work.plannedLocation)}</small>}
                <small>Início: {date(work.startedAt)} · Fim previsto: {date(work.expectedEndAt)}</small>
                {ended && <small>Fim: {date(work.endedAt)}</small>}
                <div>
                  <span className={`badge ${work.deviceId ? "good" : "work-badge-neutral"}`}>{association.label}</span>
                  <small>{association.detail}{work.deviceId && device?.name && device.name !== work.deviceId ? ` · ${work.deviceId}` : ""}</small>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function TaskCatalog({ tasks, busy, onAdd }) {
  const [message, setMessage] = useState("");
  return (
    <section className="panel wearable-panel">
      <h2>Tipos de trabalho</h2>
      <form className="task-catalog-form" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const name = new FormData(form).get("name").trim();
        setMessage("");
        if (await onAdd(name)) {
          form.reset();
          setMessage(`Tipo de trabalho adicionado: ${name}.`);
        }
      }}>
        <label htmlFor="new-task-name">Nome do tipo de trabalho
          <input id="new-task-name" name="name" required maxLength={100} pattern=".*\S.*" />
        </label>
        <button className="primary" disabled={busy}>Adicionar tipo de trabalho</button>
      </form>
      {message && <p role="status">{message}</p>}
      <ul>
        {tasks.map((task) => <li className="wearable-row" key={task.id}>{task.name}</li>)}
      </ul>
    </section>
  );
}
