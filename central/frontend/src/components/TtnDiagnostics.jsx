import { CustomSelect } from "./CustomSelect.jsx";
import { useState } from "react";
import { date } from "../services/client.js";
import { identityAction } from "../utils/ttnIdentity.js";
import { mqttEventLabel } from "../utils/eventLabels.js";

const connectionLabel = {
  disabled: "MQTT desativado",
  connecting: "A ligar à TTN",
  subscribing: "A confirmar a subscrição",
  subscribed: "Subscrição ativa",
  disconnected: "MQTT desligado",
  reconnecting: "A restabelecer ligação",
  "subscription-failed": "Subscrição falhou",
};

const connectionIssue = {
  authorization: "A TTN recusou a autenticação MQTT.",
  dns: "O backend não conseguiu resolver o endereço do servidor MQTT.",
  connection: "O backend encontrou um erro na ligação ao servidor MQTT.",
  subscription: "Não foi possível subscrever os uplinks. Verifica as permissões da ligação MQTT.",
};

const uplinkStatus = {
  processing: "A validar uplink",
  accepted: "Uplink aceite",
  rejected: "Uplink rejeitado",
  duplicate: "Uplink duplicado",
};

const rejectionReason = {
  "invalid-json": "Mensagem MQTT com JSON inválido.",
  "identity-mismatch": "A aplicação ou o ID do dispositivo difere do tópico MQTT.",
  "invalid-dev-eui": "A mensagem não contém um DevEUI válido.",
  "unsupported-fport": "FPort incompatível. O wearable usa FPort 3.",
  "invalid-payload": "Formato ou campos do payload FPort 3 inválidos.",
  "unknown-device": "DevEUI por registar em Dispositivos.",
  "ingest-failed": "A central não conseguiu registar o uplink.",
};

function UplinkTime({ uplink }) {
  return <>
    <time dateTime={uplink.at}>{date(uplink.at)}</time>
    {(uplink.devEui || uplink.fPort != null) && <small>
      {uplink.devEui && <>DevEUI <span className="operator-identifier">{uplink.devEui}</span></>}
      {uplink.devEui && uplink.fPort != null && " · "}
      {uplink.fPort != null && <>FPort {uplink.fPort}</>}
    </small>}
  </>;
}

function IdentityActionButton({ uplink, devices, onIdentityAction }) {
  const action = identityAction(uplink, devices);
  return action && <button type="button" className="operator-identity-link" onClick={() => onIdentityAction(uplink)}>{action.label}</button>;
}

export function TtnDiagnostics({ diagnostics, devices = [], onIdentityAction }) {
  const { connection, lastConnectedAt, issue, lastUplink, lastAccepted, lastRejected } = diagnostics ?? {};
  return <section className="panel wearable-panel" aria-labelledby="ttn-diagnostics-title">
    <div className="operator-panel-heading">
      <h2 id="ttn-diagnostics-title">Diagnóstico TTN</h2>
      <span className="badge" data-connection={connection}>
        {connectionLabel[connection] ?? "Diagnóstico indisponível"}
      </span>
    </div>
    <p className="operator-term-help">MQTT é o protocolo que entrega as mensagens dos wearables à central. DevEUI identifica o wearable na TTN; FPort indica o tipo de mensagem (os dados deste wearable usam a porta 3).</p>
    {diagnostics && <dl className="operator-monitor-status">
      <div>
        <dt>Última ligação MQTT</dt>
        <dd>
          {lastConnectedAt ? <time dateTime={lastConnectedAt}>{date(lastConnectedAt)}</time> : "Ainda sem ligação"}
          {issue && <small>{connectionIssue[issue]}</small>}
        </dd>
      </div>
      <div>
        <dt>Último uplink recebido</dt>
        <dd>
          {lastUplink ? <>
            <strong>{uplinkStatus[lastUplink.status]}</strong>
            <br /><UplinkTime uplink={lastUplink} />
          </> : connection === "subscribed" ? "À espera de uplink" : "Sem uplinks registados"}
        </dd>
      </div>
      <div>
        <dt>Último uplink aceite</dt>
        <dd>{lastAccepted ? <UplinkTime uplink={lastAccepted} /> : "Sem uplinks aceites"}</dd>
      </div>
      <div>
        <dt>Último uplink rejeitado</dt>
        <dd>{lastRejected ? <>
          <strong>{rejectionReason[lastRejected.reason]}</strong>
          <br /><UplinkTime uplink={lastRejected} />
          <IdentityActionButton uplink={lastRejected} devices={devices} onIdentityAction={onIdentityAction} />
        </> : "Sem uplinks rejeitados"}</dd>
      </div>
    </dl>}
  </section>;
}

const countLabels = {
  received: "Recebidas",
  accepted: "Aceites",
  rejected: "Rejeitadas",
  duplicate: "Duplicadas",
};

const statusClass = { accepted: "badge good", rejected: "badge work-badge-warning" };
const formatCount = new Intl.NumberFormat("pt-PT");

export function TtnMqttLog({ diagnostics, devices = [], onIdentityAction }) {
  const [search, setSearch] = useState("");
  const [result, setResult] = useState("");
  const { counts, log = [], logLimit } = diagnostics ?? {};
  const query = search.trim().toLowerCase();
  const devEuiQuery = query.replace(/[\s:-]/g, "").toUpperCase();
  const visible = log.filter((entry) => (!result || entry.status === result) &&
    (!query || entry.ttnDeviceId?.includes(query) || (devEuiQuery && entry.devEui?.includes(devEuiQuery))));

  return <section className="panel wearable-panel" aria-labelledby="mqtt-log-title">
    <div className="operator-panel-heading">
      <div>
        <h2 id="mqtt-log-title">Log MQTT</h2>
        {counts && <p>Contadores desde o arranque do backend. A tabela guarda as últimas {logLimit} mensagens.</p>}
        <p className="operator-term-help">MQTT transporta as mensagens da TTN para a central. DevEUI é o identificador do wearable; FPort indica o tipo de mensagem (espera-se 3).</p>
      </div>
    </div>
    {counts ? <>
      <dl className="operator-monitor-status operator-mqtt-counts">
        {Object.entries(countLabels).map(([key, label]) => <div key={key}>
          <dt>{label}</dt>
          <dd><strong>{formatCount.format(counts[key])}</strong></dd>
        </div>)}
      </dl>
      <div className="operator-mqtt-filters">
        <label>Pesquisar por dispositivo TTN ou DevEUI
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>Resultado
          <CustomSelect value={result} onChange={(event) => setResult(event.target.value)}>
            <option value="">Todos os resultados</option>
            {Object.entries(uplinkStatus).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </CustomSelect>
        </label>
      </div>
      {visible.length ? <div className="operator-mqtt-table" role="region" aria-label="Mensagens MQTT" tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">Receção</th>
            <th scope="col">Dispositivo TTN</th>
            <th scope="col">DevEUI</th>
            <th scope="col">FPort</th>
            <th scope="col">Evento</th>
            <th scope="col">Resultado</th>
            <th scope="col">Motivo</th>
          </tr></thead>
          <tbody>
            {visible.map((entry) => <tr key={entry.sequence}>
              <td><time dateTime={entry.at}>{date(entry.at)}</time></td>
              <td>{entry.ttnDeviceId ? <span className="operator-identifier">{entry.ttnDeviceId}</span> : "—"}</td>
              <td>{entry.devEui ? <code className="operator-identifier">{entry.devEui}</code> : "—"}</td>
              <td>{entry.fPort ?? "—"}</td>
              <td className="operator-mqtt-event">{mqttEventLabel(entry)}</td>
              <td><span className={statusClass[entry.status] ?? "badge"}>{uplinkStatus[entry.status]}</span></td>
              <td>{rejectionReason[entry.reason] ?? "—"}
                <IdentityActionButton uplink={entry} devices={devices} onIdentityAction={onIdentityAction} />
              </td>
            </tr>)}
          </tbody>
        </table>
      </div> : <p className="operator-empty">{log.length ? "Nenhuma mensagem corresponde aos filtros." : "Ainda não foram recebidas mensagens MQTT."}</p>}
    </> : <p className="operator-empty">Log MQTT indisponível.</p>}
  </section>;
}
