import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, BellRing, ExternalLink, X } from "lucide-react";
import { faultLabels } from "./domain.js";
import { taskName } from "./work.js";
import { date } from "./client.js";
import { PositionDetails } from "./PositionDetails.jsx";
import { IncidentDroneDispatch } from "./IncidentDroneDispatch.jsx";
import {
  dismissNotice,
  initialNotices,
  nextNotice,
  receiveAlerts,
} from "./alertNotifications.js";
export function AlertModal({ state, onOpen }) {
  const [notices, setNotices] = useState(initialNotices);
  const dialog = useRef(null);
  const titleId = useId(),
    descriptionId = useId();
  useEffect(() => {
    setNotices((previous) => receiveAlerts(previous, state.alerts));
  }, [state.alerts]);
  const notice = nextNotice(notices, state.alerts);
  const alert = state.alerts.find((a) => a.id === notice?.id);
  const open = !!alert;
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  const dismiss = () => {
    if (notice) setNotices((previous) => dismissNotice(previous, notice.id));
  };
  const session = state.sessions.find((s) => s.id === alert?.sessionId);
  const technician = session
    ? state.technicians.find((t) => t.id === session.technicianId)
    : state.technicians.find((t) => t.deviceId === alert?.deviceId);
  const device = state.devices.find((d) => d.id === alert?.deviceId);
  const emergency = alert?.status === "emergency";
  const remaining = notices.pending.filter((n) =>
    state.alerts.some((a) => a.id === n.id && !a.resolvedAt),
  ).length;
  return (
    <dialog
      ref={dialog}
      className={
        "incident-modal " + (emergency ? "is-emergency" : "is-warning")
      }
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      {alert && (
        <>
          <div className="incident-modal-heading">
            <div className="incident-modal-symbol">
              {emergency ? <AlertTriangle size={27} /> : <BellRing size={27} />}
            </div>
            <div>
              <span className="incident-modal-eyebrow">
                LORA GUARDIAN ·{" "}
                {emergency ? "ATENÇÃO IMEDIATA" : "AVISO OPERACIONAL"}
              </span>
              <h2 id={titleId}>
                {notice?.escalated
                  ? "Incidente escalado para emergência"
                  : emergency
                    ? "Emergência detetada"
                    : "Novo alerta"}
              </h2>
            </div>
            <button
              className="incident-modal-close"
              aria-label="Dispensar este aviso"
              onClick={dismiss}
            >
              <X size={20} />
            </button>
          </div>
          <div className="incident-modal-body">
            <div className="incident-modal-kind">{faultLabels[alert.kind]}</div>
            <p id={descriptionId}>
              {technician?.name ?? "Técnico não associado"} ·{" "}
              {device?.name ?? alert.deviceId}
            </p>
            <div className="incident-modal-summary">
              <div>
                <span>Dispositivo</span>
                <strong>{alert.deviceId}</strong>
              </div>
              <div>
                <span>Deteção</span>
                <strong>{date(alert.createdAt)}</strong>
              </div>
              <div>
                <span>Local do trabalho</span>
                <strong>{session?.site ?? "Sem sessão associada"}</strong>
              </div>
              <div>
                <span>Tarefa</span>
                <strong>
                  {alert.task ? taskName(state.tasks, alert.task) : "Não indicada"}
                </strong>
              </div>
            </div>
            <span className="badge">
              {device?.source === "simulated"
                ? "Incidente simulado"
                : "Dispositivo real"}
              {alert.devEui ? " · " + alert.devEui : ""}
            </span>
            {notice?.escalated && (
              <p className="incident-modal-message">
                O prazo de confirmação terminou sem resposta do técnico.
              </p>
            )}
            {alert.responseAt ? (
              <p className="incident-modal-message">
                O técnico respondeu às {date(alert.responseAt)}. O incidente
                continua a aguardar avaliação.
              </p>
            ) : (
              alert.deadlineAt && (
                <p className="incident-modal-message">
                  Prazo de confirmação: {date(alert.deadlineAt)}.
                </p>
              )
            )}
            <PositionDetails
              position={alert.location}
              referenceTime={alert.createdAt}
              label="Posição registada na deteção"
            />
            <IncidentDroneDispatch key={alert.id} alert={alert} autoOpen />
          </div>
          <div className="incident-modal-footer">
            <p>
              {remaining > 1
                ? remaining +
                  " avisos por consultar. Abrir acompanhamento mostra todos."
                : "Fechar este aviso não encerra o incidente."}
            </p>
            <div className="actions">
              <button onClick={dismiss}>Dispensar aviso</button>
              <button
                className="incident-modal-action"
                onClick={() => {
                  setNotices((previous) => ({ ...previous, pending: [] }));
                  onOpen();
                }}
              >
                Abrir acompanhamento <ExternalLink size={15} />
              </button>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}
