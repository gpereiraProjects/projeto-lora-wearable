import { useId, useState } from "react";
import { date } from "../../services/client.js";
import { formatWorkLocation, taskName, wearableAssociation } from "../../utils/work.js";
import { SourceBadge } from "../../components/SourceBadge.jsx";
import { WorkMap } from "../../components/WorkMap.jsx";
import { compactSimId, shortDateTime, workDateRange } from "../../utils/operatorPresentation.js";
import { useOperatorList } from "../../hooks/useOperatorList.js";
import { RecordPagination } from "../../components/RecordWindowControls.jsx";
import { OperatorActionFeedback } from "../../components/OperatorActionFeedback.jsx";

function WearableAssignment({ work, technician, devices, tasks, onAssign, busy, status }) {
  const [selectedId, setSelectedId] = useState("");
  const [showMap, setShowMap] = useState(false);
  const candidates = work.associationCandidates;
  const selected = candidates.find(candidate => candidate.deviceId === selectedId);
  const technicianName = technician?.name ?? compactSimId(work.technicianId);

  return <article className="wearable-card operator-assignment-card">
    <div className="wearable-card-heading">
      <strong>{technicianName}</strong>
      <SourceBadge source={work.deviceSource} />
    </div>
    <small>{taskName(tasks, work.task)} · {work.site}</small>
    <details className="operator-details" onToggle={(event) => setShowMap(event.currentTarget.open)}>
      <summary>Ver posições no mapa</summary>
      {showMap && <>
        <p>O marcador de contorno escuro indica o ponto de trabalho. Os marcadores âmbar indicam os wearables candidatos.</p>
        <WorkMap point={work.plannedLocation} candidates={candidates} label={`Posições da tarefa de ${technicianName}`} />
      </>}
    </details>
    <form className="operator-assignment-form" onSubmit={(event) => {
      event.preventDefault();
      if (!busy && selected) void onAssign(work.id, selected.deviceId);
    }}>
      <fieldset disabled={busy}>
        <legend>Seleciona o wearable de {technicianName}</legend>
        {candidates.map((candidate) => {
          const device = devices.get(candidate.deviceId);
          return <label key={candidate.deviceId} className="operator-assignment-option">
            <input type="radio" name="deviceId" value={candidate.deviceId} checked={selectedId === candidate.deviceId}
              onChange={() => setSelectedId(candidate.deviceId)} />
            <span>
              <strong>{device?.name ?? candidate.deviceId}</strong>
              <small><span className="operator-identifier" title={candidate.deviceId}>{compactSimId(candidate.deviceId)}</span> · {candidate.distanceMetres} m do ponto marcado</small>
              <small>Heartbeat usado · {date(candidate.position.received_at)}</small>
            </span>
          </label>;
        })}
      </fieldset>
      <button className="primary" disabled={busy || !selected}>Confirmar atribuição</button>
    </form>
    <OperatorActionFeedback status={status} />
  </article>;
}

export function WearableAssignmentPanel({ sessions, technicians, devices, tasks, onAssign, busyFor, statusFor, headingLevel = 2 }) {
  const Heading = `h${headingLevel}`;
  return <section className="panel wearable-panel operator-assignments-panel" aria-labelledby="wearable-assignments-title">
    <div className="operator-panel-heading">
      <Heading id="wearable-assignments-title">Atribuições a confirmar</Heading>
      {sessions.length > 0 && <span className="badge work-badge-warning">{sessions.length} por confirmar</span>}
    </div>
    <p>As distâncias deram empate. Confirma qual dos wearables está com cada técnico.</p>
    <div className="wearable-grid">
      {sessions.map(work => <WearableAssignment key={work.id} work={work} technician={technicians.get(work.technicianId)}
        devices={devices} tasks={tasks} onAssign={onAssign}
        busy={busyFor(`work/${work.id}`)} status={statusFor(`work/${work.id}`)} />)}
    </div>
  </section>;
}

export function WearableWorkPanel({ sessions, technicians, devices, tasks, now, ended = false, headingLevel = 2, footer, scope = "" }) {
  const headingId = useId();
  const Heading = `h${headingLevel}`;
  const visible = sessions.filter((work) => Boolean(work.endedAt) === ended)
    .sort((a, b) => ended ? Date.parse(b.endedAt) - Date.parse(a.endedAt) : Date.parse(a.expectedEndAt) - Date.parse(b.expectedEndAt));

  const list = useOperatorList(visible, { limit: 12, scope, text: (work) =>
    `${technicians.get(work.technicianId)?.name ?? work.technicianId} ${work.site ?? ""} ${devices.get(work.deviceId)?.name ?? ""} ${work.deviceId ?? ""} ${compactSimId(work.deviceId)}`,
  });
  const rows = ended ? visible : list.items;
  return (
    <section className="panel wearable-panel operator-work-panel" aria-labelledby={headingId}>
      <Heading id={headingId}>{ended ? "Trabalhos terminados" : `Trabalhos em curso (${visible.length})`}</Heading>
      {!ended && <div className="operator-list-toolbar">
        <label htmlFor={`${headingId}-search`}>Pesquisar trabalhos
          <input id={`${headingId}-search`} type="search" value={list.query} placeholder="Por técnico, local ou wearable" onChange={(event) => list.setQuery(event.target.value)} />
        </label>
        <p role="status">{list.total} de {visible.length} trabalhos · {list.items.length} nesta página</p>
      </div>}
      {!ended && visible.length > 0 && !list.total && <p className="operator-empty">Nenhum trabalho corresponde à pesquisa.</p>}
      {!visible.length && <p>{ended ? "Sem trabalhos terminados para este filtro." : "Sem trabalhos em curso para este filtro."}</p>}
      {visible.length > 0 && (
        <div className="wearable-grid operator-work-grid">
          {rows.map((work) => {
            const technician = technicians.get(work.technicianId);
            const device = devices.get(work.deviceId);
            const association = wearableAssociation(work, device);
            const assignment = work.events?.findLast(event => event.kind === "device-associated");
            return (
              <article className="wearable-card operator-work-card" key={work.id} data-overdue={!ended && Date.parse(work.expectedEndAt) <= now || undefined}>
                <div className="wearable-card-heading">
                  <strong title={technician ? undefined : work.technicianId}>{technician?.name ?? compactSimId(work.technicianId)}</strong>
                  <SourceBadge source={work.deviceSource ?? device?.source} />
                  {!ended && Date.parse(work.expectedEndAt) <= now && <span className="badge work-badge-warning">Em atraso</span>}
                </div>
                <small>{taskName(tasks, work.task)} · {work.site}</small>
                {work.plannedLocation && <small>Ponto marcado: <span className="operator-identifier">{formatWorkLocation(work.plannedLocation)}</span></small>}
                <small className="operator-work-dates" title="Início → fim previsto">{workDateRange(work.startedAt, work.expectedEndAt)}</small>
                {ended && <small>Fim: {shortDateTime(work.endedAt)}</small>}
                <div>
                  <span className={`badge ${ended ? "work-badge-neutral" : work.deviceId ? "good" : "work-badge-warning"}`}>{association.label}</span>
                  <small><span title={work.deviceId ?? undefined}>{ended && !work.deviceId ? "Sem wearable associado durante o trabalho." : compactSimId(association.detail)}</span>{work.deviceId && device?.name && device.name !== work.deviceId ? <> · <span className="operator-identifier" title={work.deviceId}>{compactSimId(work.deviceId)}</span></> : ""}</small>
                </div>
                {assignment && <details className="operator-details">
                  <summary>Registo da atribuição</summary>
                  <p>{assignment.detail} · {date(assignment.at)}</p>
                </details>}
              </article>
            );
          })}
        </div>
      )}
      {!ended && <RecordPagination value={list} onChange={list.setPage} label="trabalhos em curso" />}
      {footer}
    </section>
  );
}

export function TaskCatalog({ tasks, busy, status, onAdd, headingLevel = 2 }) {
  const [message, setMessage] = useState("");
  const Heading = `h${headingLevel}`;
  return (
    <section className="panel wearable-panel operator-task-catalog">
      <Heading>Tipos de trabalho</Heading>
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
      <OperatorActionFeedback status={status?.pending || status?.error ? status : null} />
      {message && <p role="status">{message}</p>}
      <ul>
        {tasks.map((task) => <li className="wearable-row" key={task.id}>{task.name}</li>)}
      </ul>
    </section>
  );
}
